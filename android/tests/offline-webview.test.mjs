// Browser transport tests using a small IndexedDB and fetch harness.
// Real Android WebView rendering still requires an instrumented/device test.
import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
const script = fs.readFileSync(new URL("../src/main/assets/bettershift-offline.js",import.meta.url),"utf8");
const origin = "http://bettershift.local";
const delay = () => new Promise(r => setTimeout(r,15));
function environment(shared, server) {
  const navigator = new class Navigator { get onLine(){ return server.online; } }();
  class Navigator {}
  // Expose the prototype carrying the actual getter (the script captures it).
  const NavigatorType = navigator.constructor;
  const document = {body:null,hidden:false,addEventListener(){}};
  const events = new Map();
  const win = {addEventListener(name,fn){events.set(name,fn);}};
  win.top = win;
  function request(input,init){return new Request(typeof input==="string" ? new URL(input,origin) : input,init)}
  const idb = {
    open(){
      const r = {};
      queueMicrotask(()=>{
        r.result = {createObjectStore(){}, transaction(){
          const t = {objectStore(){return {
            get(key){const req={};queueMicrotask(()=>{req.result=structuredClone(shared.get(key));req.onsuccess?.();});return req;},
            put(value,key){shared.set(key,structuredClone(value));queueMicrotask(()=>t.oncomplete?.());}
          }}};
          return t;
        }};
        r.onupgradeneeded?.();r.onsuccess?.();
      });
      return r;
    }
  };
  const response = (data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
  win.fetch=async req=>{
    if(!server.online)throw new TypeError("Offline");
    const u=new URL(req.url),p=u.pathname,m=req.method;
    if(p==="/api/auth/get-session")return response(server.user?{user:{id:server.user,name:server.user},session:{token:"do-not-cache"}}:null);
    if(p==="/api/calendars")return response([{id:"c1",name:"Roster",ownerId:server.user,signupsEnabled:true,capabilities:["viewShifts","createShift","editAnyShift","deleteAnyShift","signUpSelf"]}]);
    if(p==="/api/shifts"&&m==="GET")return response([...server.rows.values()]);
    if(p==="/api/shifts"&&m==="POST"){
      const body=await req.json(),id="server-"+(++server.created);
      const row={...body,id,signups:[],createdBy:server.user,createdAt:"v1",updatedAt:"v1"};
      server.rows.set(id,row);return response(row,201);
    }
    const gm=p.match(/^\/api\/shifts\/([^/]+)\/signups(?:\/([^/]+))?$/);
    if(gm){
      const row=server.rows.get(gm[1]);if(!row)return response({error:"not found"},404);
      if(m==="GET")return response(row.signups);
      if(m==="POST"){
        if(row.signups.some(x=>x.id===server.user))return response({error:"duplicate"},409);
        row.signups.push({id:server.user,name:server.user});server.signupPosts++;return response(row.signups,201);
      }
      if(m==="DELETE"){row.signups=row.signups.filter(x=>x.id!==gm[2]);return response({success:true});}
    }
    const sm=p.match(/^\/api\/shifts\/([^/]+)$/);
    if(sm){
      const row=server.rows.get(sm[1]);if(!row)return response({error:"not found"},404);
      if(m==="GET")return response(row);
      if(m==="PUT"){Object.assign(row,await req.json(),{updatedAt:"v"+(++server.edited+1)});return response(row);}
      if(m==="DELETE"){server.rows.delete(sm[1]);return response({success:true});}
    }
    return response({error:"unsupported"},404);
  };
  const context={window:win,document,navigator,Navigator:NavigatorType,location:{origin,reload(){}},indexedDB:idb,
    Request:request,Response,URL,URLSearchParams,AbortController,crypto:globalThis.crypto,
    setTimeout,clearTimeout,setInterval:()=>0,confirm:()=>false,console};
  vm.createContext(context);vm.runInContext(script,context);
  return {fetch:(p,init)=>win.fetch(p,init),sync:async()=>{win.__betterShiftSyncNow();for(let i=0;i<12;i++)await delay();}};
}
const body = data => ({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
const put = data => ({...body(data),method:"PUT"});
function fixture(){
  return {online:true,user:"alice",created:0,edited:0,signupPosts:0,
    rows:new Map([["s1",{id:"s1",calendarId:"c1",date:"2026-12-07",title:"Morning",startTime:"08:00",endTime:"14:00",updatedAt:"v1",createdAt:"v1",createdBy:"alice",signups:[]} ]])};
}
async function prime(app){
  assert.equal((await app.fetch("/api/auth/get-session")).status,200);
  await app.fetch("/api/calendars");await app.fetch("/api/shifts?calendarId=c1");await delay();
}
test("offline reload preserves original API data and durably replays create, edit and signup",async()=>{
  const shared=new Map(),server=fixture();let app=environment(shared,server);
  await prime(app);
  assert.equal(shared.get("account:alice").session.session.token,undefined);
  server.online=false;
  const create=await app.fetch("/api/shifts",body({calendarId:"c1",date:"2026-12-08",title:"Night",startTime:"20:00",endTime:"08:00"}));
  assert.equal(create.status,201);const local=(await create.json()).id;assert.match(local,/^offline-/);
  assert.equal((await app.fetch("/api/shifts/"+local,put({title:"Evening"}))).status,200);
  assert.equal((await app.fetch("/api/shifts/s1/signups",body({}))).status,201);
  assert.equal(shared.get("account:alice").queue.length,3);
  app=environment(shared,server);
  const cached=await (await app.fetch("/api/shifts?calendarId=c1")).json();
  assert.equal(cached.find(s=>s.id===local).title,"Evening");
  assert.equal(cached.find(s=>s.id==="s1").signups[0].id,"alice");
  server.online=true;await app.sync();
  assert.equal(shared.get("account:alice").queue.length,0);
  assert.equal(server.created,1);assert.equal(server.signupPosts,1);
  assert.equal(server.rows.get("server-1").title,"Evening");
});
test("offline withdrawal is saved and a later server permission/account change is not replayed",async()=>{
  const shared=new Map(),server=fixture();server.rows.get("s1").signups=[{id:"alice",name:"alice"}];
  const app=environment(shared,server);await prime(app);server.online=false;
  assert.equal((await app.fetch("/api/shifts/s1/signups/alice",{method:"DELETE"})).status,200);
  assert.deepEqual(await (await app.fetch("/api/shifts/s1/signups")).json(),[]);
  server.user="bob";server.online=true;await app.sync();
  assert.equal(shared.get("account:alice").queue.length,1);
  assert.equal(server.rows.get("s1").signups.length,1);
});
test("stale edits remain blocked for review, rather than overwriting another device",async()=>{
  const shared=new Map(),server=fixture(),app=environment(shared,server);await prime(app);server.online=false;
  assert.equal((await app.fetch("/api/shifts/s1",put({title:"My edit"}))).status,200);
  server.rows.get("s1").updatedAt="v2";server.rows.get("s1").title="Server edit";server.online=true;await app.sync();
  assert.equal(shared.get("account:alice").queue[0].state,"blocked");
  assert.equal(server.rows.get("s1").title,"Server edit");
});

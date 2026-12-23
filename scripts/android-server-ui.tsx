import * as React from "react";
import { createRoot } from "react-dom/client";
import { CalendarDays, Server, ArrowRight, RefreshCw, Moon, Sun, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";

type State={base:string;pending:number;dark:boolean;message?:string;error?:string};
const native=()=> (window as Window & {ServerConnection?:{postMessage:(data:string)=>void;onmessage:((event:MessageEvent)=>void)|null}}).ServerConnection;
function send(action:string, extra:object={}){native()?.postMessage(JSON.stringify({action,...extra}))}
function Setup(){
 const [state,setState]=React.useState<State>({base:"",pending:0,error:native()?undefined:"Android connection bridge unavailable. Restart the app.",dark:matchMedia("(prefers-color-scheme: dark)").matches});
 const [address,setAddress]=React.useState("");
 const [ready,setReady]=React.useState(false);
 const [editing,setEditing]=React.useState(false);
 const [clear,setClear]=React.useState(false);
 React.useEffect(()=>{
  const bridge=native();
  if(!bridge)return
  bridge.onmessage=(event:MessageEvent)=>{try{const value=JSON.parse(event.data) as State;setState(value);setAddress(value.base);setReady(true);if(value.error)setEditing(true)}catch{setState(s=>({...s,error:"Invalid connection response."}))}};
  send("init");
  return ()=>{bridge.onmessage=null};
 },[]);
 React.useEffect(()=>{document.documentElement.classList.toggle("dark",state.dark)},[state.dark]);
 function connect(e:React.FormEvent){e.preventDefault();send("connect",{address:address.trim()})}
 const change=editing||!state.base;
 return <div className="min-h-screen bg-background text-foreground">
  <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-background px-4">
   <span className="flex size-[26px] shrink-0 items-center justify-center rounded-[7px] bg-brand"><CalendarDays className="size-[15px] text-white"/></span>
   <span className="flex-1 truncate text-[15px] font-semibold text-fg-strong">BetterShift</span>
   <Button variant="outline" size="icon" disabled={!ready} aria-label="Toggle theme" onClick={()=>send("theme",{dark:!state.dark})}>{state.dark?<Sun/>:<Moon/>}</Button>
  </header>
  <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-4 pt-8">
   <div className="space-y-2"><div className="flex size-10 items-center justify-center rounded-lg bg-brand-soft text-brand-ink"><Server className="size-5"/></div><h1 className="text-xl font-semibold text-fg-strong">Server connection</h1><p className="text-sm text-fg-secondary">Connect to your self-hosted BetterShift instance.</p></div>
   <section className="space-y-4 rounded-xl border border-line bg-surface-card p-4 shadow-xs">
    <form className="space-y-3" onSubmit={connect}>
     <label htmlFor="server-url" className="block text-sm font-medium text-fg-secondary">Server address</label>
     <Input id="server-url" type="url" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} placeholder="https://shifts.example.com" value={address} onChange={e=>setAddress(e.target.value)} disabled={!ready||!change} required/>
     <p className="text-xs text-fg-tertiary">Use HTTPS outside your trusted local network. Include the port if required.</p>
     {state.error&&<p role="alert" className="rounded-lg border border-danger-line bg-danger-soft p-3 text-sm text-danger-body">{state.error}</p>}
     {state.message&&<p role="status" className="text-sm text-fg-secondary">{state.message}</p>}
     <Button type="submit" size="lg" className="w-full" disabled={!ready||!address.trim()}>{change?"Save and connect":"Open BetterShift"}<ArrowRight/></Button>
     {state.base&&<Button type="button" variant="outline" className="w-full" disabled={!ready} onClick={()=>{if(change){setAddress(state.base);setEditing(false)}else setEditing(true)}}>{change?"Cancel changes":"Change server address"}</Button>}
    </form>
   </section>
   {state.pending>0&&<section className="space-y-3 rounded-xl border border-warning-line bg-warning-surface p-4"><p className="text-sm text-warning-title">{state.pending} legacy changes pending. Resolve these before changing servers.</p><Button variant="outline" className="w-full" onClick={()=>send("legacy")}>Resolve pending changes</Button></section>}
   <section className="space-y-2 rounded-xl border border-line bg-surface-card p-4">
    <h2 className="text-sm font-semibold text-fg-strong">App settings</h2>
    <Button variant="outline" className="w-full justify-start" disabled={!ready} onClick={()=>send("updates")}><RefreshCw/> Check for APK updates</Button>
    <Button variant="outline" className="w-full justify-start" disabled={!ready||state.pending>0} onClick={()=>setClear(true)}><Settings2/> Clear legacy cache</Button>
   </section>
   <p className="text-center text-xs text-fg-tertiary">BetterShift Android 0.6.2</p>
  </main>
  <Dialog open={clear} onOpenChange={setClear}><DialogContent><DialogHeader><DialogTitle>Clear legacy cache?</DialogTitle><DialogDescription>This clears only the old native calendar cache. WebView offline data is not deleted.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={()=>setClear(false)}>Cancel</Button><Button variant="destructive" onClick={()=>{setClear(false);send("clear")}}>Clear legacy cache</Button></DialogFooter></DialogContent></Dialog>
 </div>
}
createRoot(document.getElementById("root")!).render(<Setup/>);

import * as React from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { ScanText, Plus, RefreshCw, CalendarDays, ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parse, norm } from "./android-roster-parser.mjs";
declare const __ANDROID_SCANNER_CSS__: string;
const css = __ANDROID_SCANNER_CSS__;

type Word = { text: string; x: number; y: number; h: number };
type Duty = { date: string; type: string; start: string; end: string; source: string; selected: boolean };
type Cal = { id: string; name: string; color?: string; capabilities?: string[] };
const scannerWindow = window as Window & {
  RosterScanner?: {postMessage: (message:string)=>void};
  __rosterOCR?: (input:Word[])=>void;
};
const bridge = () => scannerWindow.RosterScanner;
async function json(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, credentials: "same-origin", headers: { Accept: "application/json", ...init?.headers } });
  if (!response.ok) throw new Error("Server returned HTTP " + response.status + ". Check your connection and calendar permissions.");
  if (!(response.headers.get("content-type") || "").includes("json")) throw new Error("Server returned a web page instead of calendar data. Sign in to BetterShift and check the server URL.");
  return response.json();
}
const Field = ({label, children}: {label: string; children: React.ReactNode}) => <label className="grid min-w-0 gap-1.5 text-sm font-medium text-fg-secondary">{label}{children}</label>;

function Scanner({host, trigger}: {host: HTMLElement; trigger: HTMLElement}) {
  const [open,setOpen] = React.useState(false);
  const [name,setName] = React.useState("");
  const [year,setYear] = React.useState(String(new Date().getFullYear()));
  const [month,setMonth] = React.useState(String(new Date().getMonth()+1));
  const [words,setWords] = React.useState<Word[]>([]);
  const [duties,setDuties] = React.useState<Duty[]>([]);
  const [calendars,setCalendars] = React.useState<Cal[]>([]);
  const [calendar,setCalendar] = React.useState("");
  const [message,setMessage] = React.useState("");
  const [busy,setBusy] = React.useState(false);
  const [confirmImport,setConfirmImport] = React.useState(false);
  const selected = duties.filter(d=>d.selected);
  const extract = React.useCallback((input: Word[]) => {
    if(!name.split(",").some(value=>norm(value)) || !Number.isInteger(+year) || +year<1900 || +year>2200 || +month<1 || +month>12) { setMessage("Enter a valid name, year and month."); return; }
    const found = parse(input,+year,+month,name.split(",").map(norm).filter(Boolean)) as Omit<Duty,"selected">[];
    setDuties(found.map(d=>({...d,selected:true})));
    setMessage(found.length ? found.length+" candidate duties. Verify dates and times against your roster." : "No matching duties found. Check the name and month or add a duty manually.");
    setConfirmImport(false);
  },[name,year,month]);
  React.useEffect(()=>{
    if(!open)return;
    let active=true;

    json("/api/calendars").then(data=>{
      if(!active)return;
      if(!Array.isArray(data))throw new Error("Unexpected calendar response.");
      const list=data.filter((c:Cal)=>c.id&&c.name&&(!Array.isArray(c.capabilities)||c.capabilities.includes("createShift")));
      setCalendars(list);setCalendar(old=>list.some((c:Cal)=>c.id===old)?old:(list[0]?.id||""));
      setMessage(list.length?"Choose an image to scan.":"No editable calendars found. Sign in and open your calendar online.");
    }).catch(e=>{if(active){setCalendars([]);setCalendar("");setMessage(e.message)}});
    return ()=>{active=false};
  },[open]);
  React.useEffect(()=>{
    if(!open)return;
    scannerWindow.__rosterOCR=(input:Word[])=>{setWords(input);extract(input)};
    return ()=>{delete scannerWindow.__rosterOCR};
  },[open,extract]);
  function edit(i:number, patch:Partial<Duty>) {setConfirmImport(false);setDuties(old=>old.map((d,j)=>j===i?{...d,...patch}:d))}
  async function save(){
    if(!calendar||!selected.length)return;
    if(selected.some(d=>!d.date||!d.type.trim()||!d.start||!d.end||d.start===d.end)){setMessage("Complete every selected date, duty name and time before importing.");return}
    if(!confirmImport){setConfirmImport(true);setMessage("Confirm "+selected.length+" reviewed duties in the selected calendar.");return}
    setBusy(true);setConfirmImport(false);let added=0,skipped=0;
    try {
      const existing=await json("/api/shifts?calendarId="+encodeURIComponent(calendar));
      if(!Array.isArray(existing))throw new Error("Unexpected shift response.");
      for(const d of selected){
        if(existing.some((s:{calendarDay?:string;date?:string;startTime:string;endTime:string})=>String(s.calendarDay||s.date).slice(0,10)===d.date&&s.startTime===d.start&&s.endTime===d.end)){skipped++}
        else {
          const body={calendarId:calendar,date:d.date,title:d.type,startTime:d.start,endTime:d.end,color:"#2563eb",isAllDay:false};
          await json("/api/shifts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
          existing.push(body);added++;
        }
        setDuties(old=>old.map(x=>x===d?{...x,selected:false}:x));
      }
      setMessage(added+" saved or queued, "+skipped+" duplicates skipped. Refresh your calendar to view.");
    }catch(e){setMessage(added+" saved or queued before stopping. "+(e instanceof Error?e.message:String(e)))}
    finally{setBusy(false)}
  }
  return <>
    {createPortal(<Button type="button" variant="outline" size="icon" aria-label="Scan duty roster" title="Scan duty roster" onClick={()=>setOpen(true)}><ScanText/></Button>,trigger)}
    <Dialog open={open} onOpenChange={v=>{if(!busy){setOpen(v);setConfirmImport(false)}}}>
      <DialogContent portalContainer={host} className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl" showCloseButton={!busy}>
        <DialogHeader className="shrink-0 border-b border-line px-4 py-4 pr-12 text-left">
          <DialogTitle>Import duty roster</DialogTitle>
          <DialogDescription>BetterShift Android 0.6.2 · Offline OCR</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <div className="grid gap-3 rounded-xl border border-line bg-surface-panel p-3">
            <Field label="Name on roster"><Input placeholder="Enter name or comma-separated variants" value={name} onChange={e=>{setName(e.target.value);setDuties([]);setConfirmImport(false)}} disabled={busy}/></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Year"><Input type="number" min={1900} max={2200} value={year} onChange={e=>setYear(e.target.value)} disabled={busy}/></Field>
              <Field label="Month"><Input type="number" min={1} max={12} value={month} onChange={e=>setMonth(e.target.value)} disabled={busy}/></Field>
            </div>
            <Field label="Calendar">
              <Select value={calendar} onValueChange={v=>{setCalendar(v);setConfirmImport(false)}} disabled={busy||!calendars.length}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Select calendar"/></SelectTrigger>
                <SelectContent portalContainer={host}>{calendars.map(c=><SelectItem key={c.id} value={c.id}><span className="size-2 rounded-full" style={{backgroundColor:c.color||"#2563eb"}}/>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Button size="lg" className="w-full" disabled={busy||!name.split(",").some(value=>norm(value))} onClick={()=>{if(bridge()){setMessage("Select a roster image. OCR runs on your device.");bridge()?.postMessage("pick")}else setMessage("OCR requires an updated Android WebView.")}}><ImagePlus/> Choose scanned image</Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Review duties ({duties.length})</h3><Button variant="outline" size="sm" disabled={busy||!words.length} onClick={()=>extract(words)}><RefreshCw/> Re-extract</Button></div>
          {duties.map((d,i)=><section key={i} className="space-y-3 rounded-xl border border-line bg-surface-card p-3">
            <div className="flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={d.selected} disabled={busy} onChange={e=>edit(i,{selected:e.target.checked})} style={{accentColor:"var(--brand)",width:18,height:18}}/> Duty {i+1}</label><Button size="icon-sm" variant="ghost" aria-label="Remove duty" disabled={busy} onClick={()=>{setDuties(old=>old.filter((_,j)=>j!==i));setConfirmImport(false)}}><Trash2/></Button></div>
            <Field label="Date"><Input type="date" value={d.date} disabled={busy} onChange={e=>edit(i,{date:e.target.value})}/></Field>
            <Field label="Duty"><Input value={d.type} disabled={busy} onChange={e=>edit(i,{type:e.target.value})}/></Field>
            <div className="grid grid-cols-2 gap-3"><Field label="Start"><Input type="time" value={d.start} disabled={busy} onChange={e=>edit(i,{start:e.target.value})}/></Field><Field label="End"><Input type="time" value={d.end} disabled={busy} onChange={e=>edit(i,{end:e.target.value})}/></Field></div>
            {d.start&&d.end&&d.end<d.start&&<p className="text-xs text-fg-tertiary">Ends the following day.</p>}
            <p className="break-words text-xs text-fg-tertiary">Source: {d.source}</p>
          </section>)}
          <Button variant="outline" className="w-full" disabled={busy} onClick={()=>{setDuties(old=>[...old,{date:"",type:"",start:"",end:"",source:"Manual",selected:true}]);setConfirmImport(false)}}><Plus/> Add manual duty</Button>
          <p role="status" className="break-words text-sm text-fg-secondary">{message}</p>
        </div>
        <DialogFooter className="shrink-0 border-t border-line bg-background p-4"><Button variant="outline" disabled={busy} onClick={()=>setOpen(false)}>Close</Button><Button disabled={busy||!calendar||!selected.length} onClick={save}><CalendarDays/>{busy?"Importing…":confirmImport?"Confirm import":`Import ${selected.length} duties`}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

function install(){
  if(window.top!==window||location.pathname!=="/"||!document.body||document.getElementById("bs-roster-root"))return;
  const header=document.querySelector("header");if(!header)return;
  const host=document.createElement("div");host.id="bs-roster-root";host.className="bs-roster-ui";
  const trigger=document.createElement("div");trigger.className="bs-roster-ui";trigger.style.cssText="display:flex;align-items:center;padding:4px 16px";
  try{const sheet=new CSSStyleSheet();sheet.replaceSync(css);document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet]}catch{const style=document.createElement("style");style.textContent=css;document.head.append(style)}
  document.body.append(host);header.append(trigger);
  createRoot(host).render(<Scanner host={host} trigger={trigger}/>);
  new MutationObserver(()=>{if(!trigger.isConnected){const h=document.querySelector("header");if(h)h.append(trigger)}}).observe(document.body,{childList:true,subtree:true});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>{install();const observer=new MutationObserver(()=>{install();if(document.getElementById("bs-roster-root"))observer.disconnect()});observer.observe(document.body,{childList:true,subtree:true})});else install();

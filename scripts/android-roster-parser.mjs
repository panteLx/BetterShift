const defaults={"Morning":["08:00","15:00"],"Evening":["15:00","21:00"],"Night":["21:00","08:00"],"Extended day":["","20:00"],"Radiology USG":["15:00","21:00"],"Radiology day":["08:00","20:00"],"Radiology night":["21:00","08:00"],"External CT/MRI calls":["",""],"Assistant resident":["",""],"Senior resident":["",""],"Consultant on call":["",""]};
const months="jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const norm=s=>s.normalize("NFKC").trim().replace(/^dr(?:\.\s*|\s+)/i,"").toLowerCase().replace(/[^\p{L}\p{M}]/gu,"");
const match=(s,names)=>s.split(/\s*(?:\+|,|;|\bDr\.?\s+)/i).some(v=>Boolean(norm(v))&&names.includes(norm(v)));
function parse(words,year,month,names){
 const rows=[],out=[];const heights=words.map(w=>w.h).sort((a,b)=>a-b),tol=Math.max(3,(heights[Math.floor(heights.length/2)]||12)*.65);
 for(const w of [...words].sort((a,b)=>a.y-b.y)){let r=rows.find(r=>Math.abs(r.y-w.y)<tol);if(!r){r={y:w.y,words:[]};rows.push(r)}r.words.push(w)}
 let cols=[],date=null,previousMonth=month,rad=false;
 const emit=(type,source)=>{if(!date||!match(source,names))return;const times=defaults[type]||["",""];out.push({date,type,start:times[0],end:times[1],source})};
 for(const r of rows){const ws=r.words.sort((a,b)=>a.x-b.x),line=ws.map(w=>w.text).join(" "),low=line.toLowerCase();
 if(/morning/.test(low)&&/evening/.test(low)&&/night/.test(low)){rad=false;cols=["morning","evening","night"].map(k=>ws.find(w=>norm(w.text)===k)?.x);const m=months.indexOf(norm(ws[0].text).slice(0,3))+1;if(m){if(m<previousMonth)year++;month=m;previousMonth=m}continue}
 if(/radiology/.test(low))rad=true;
 if(/usg|external|ct\/mri|consultant/.test(low)&&!/^\d/.test(line)&&/resident|duty|calls/.test(low)){rad=true;for(const w of ws){const k=norm(w.text);if(k==="usg")cols[0]=w.x;if(k==="external"||k==="calls")cols[1]=w.x;if(k==="night")cols[2]=w.x;if(k==="assistant")cols[3]=w.x;if(k==="consultant")cols[4]=w.x}continue}
 const d=line.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/)||line.match(/^(\d{1,2})\s+(?:mon|tue|wed|thu|fri|sat|sun)/i);
 if(d){const yy=d[3]?(+d[3]<100?2000+ +d[3]:+d[3]):year,mm=d[2]?+d[2]:month,dd=+d[1];const dt=new Date(Date.UTC(yy,mm-1,dd));date=dt.getUTCDate()===dd&&dt.getUTCMonth()===mm-1?dt.toISOString().slice(0,10):null}
 if(!date)continue;
 if(rad&&/\((?:day|night|senior resident|assistant resident)\)/i.test(line)){for(const m of line.matchAll(/Dr\.?\s+([^()]+?)\s*\((day|night|senior resident|assistant resident)\)/gi)){emit({"day":"Radiology day","night":"Radiology night","senior resident":"Senior resident","assistant resident":"Assistant resident"}[m[2].toLowerCase()],m[1])}continue}
 if(cols.length<3||cols.slice(0,3).some(x=>!Number.isFinite(x)))continue;
 const cells=cols.map(()=>[]);for(const w of ws){let i=cols.findIndex((x,j)=>j===cols.length-1||w.x<(x+cols[j+1])/2);if(i>=0&&w.x>=cols[0]-(cols[1]-cols[0])/2)cells[i].push(w.text)}
 const c=cells.map(a=>a.join(" "));
 if(rad){["Radiology USG","External CT/MRI calls","Radiology night","Assistant resident","Consultant on call"].forEach((t,i)=>emit(t,c[i]||""))}
 else {emit(/cont.*2000/i.test(c[1])?"Extended day":"Morning",c[0]);emit("Evening",c[1]);emit("Night",c[2])}
 }
 return out.filter((r,i,a)=>a.findIndex(x=>x.date===r.date&&x.type===r.type)===i)
}

export { parse, norm };

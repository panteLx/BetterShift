import fs from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const root=process.cwd();
const asset=path.join(root,"android/src/main/assets/roster-import.js");
{
 const cssPath=path.join(root,"app/globals.css");
 const processed=await postcss([tailwind({base:root,optimize:true})]).process(await fs.readFile(cssPath,"utf8"),{from:cssPath});
 const tree=postcss.parse(processed.css);
 // Scope the original design system and Tailwind utilities to the Android component roots.
 // Leave keyframes and custom-property registrations unchanged.
 tree.walkRules(rule=>{
   let parent=rule.parent;
   while(parent){
     if(parent.type==="rule"||parent.type==="atrule"&&/keyframes$/i.test(parent.name))return;
     parent=parent.parent;
   }
   rule.selectors=rule.selectors.map(raw=>{
     const s=raw.trim();
     if(s===":root"||s===":host"||s==="html"||s==="body")return ".bs-roster-ui";
     if(s===".dark"||s==="html.dark")return "html.dark .bs-roster-ui";
     if(s.startsWith(".dark "))return "html.dark .bs-roster-ui "+s.slice(6);
     return ".bs-roster-ui "+s;
   });
 });
 const css=tree.toString();
 if(!css.includes("bs-roster-ui")||!css.includes("--surface-card")||!css.includes(".bg-primary"))throw new Error("Original BetterShift styles did not compile");
 const result=await build({entryPoints:["scripts/android-roster-ui.tsx"],bundle:true,write:false,format:"iife",platform:"browser",target:"chrome100",jsx:"automatic",define:{__ANDROID_SCANNER_CSS__:JSON.stringify(css),"process.env.NODE_ENV":"\"production\""},minify:true});
 const code=result.outputFiles[0].text;
 if(!code.includes("BetterShift Android 0.6.2")||code.length<100000)throw new Error("Incomplete scanner bundle");
 await fs.writeFile(asset,code);
 const setup=await build({entryPoints:["scripts/android-server-ui.tsx"],bundle:true,write:false,format:"iife",platform:"browser",target:"chrome100",jsx:"automatic",define:{"process.env.NODE_ENV":"\"production\""},minify:true});
 const setupCode=setup.outputFiles[0].text;
 if(!setupCode.includes("BetterShift Android 0.6.2")||setupCode.length<100000)throw new Error("Incomplete server setup bundle");
 await fs.writeFile(path.join(root,"android/src/main/assets/server-connection.js"),setupCode);
 await fs.writeFile(path.join(root,"android/src/main/assets/server-connection.css"),processed.css);
 console.log("Bundled original BetterShift React components and scoped stylesheet:",code.length,"bytes");
}

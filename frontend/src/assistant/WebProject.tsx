import {useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {visibleSourceText} from "../sources/SourceReader";
import type {Project} from "./context";

export default function WebProject({project,onSource}:{project:Project;onSource:(id:number,text:string)=>void}) {
  const [folder,setFolder]=useState("");
  const [error,setError]=useState("");
  const [citation,setCitation]=useState("");
  async function prepare() {
    setError("");
    try {
      const sources=(project.sources??[]).map(s=>({id:s.id,filename:s.filename,text:visibleSourceText(s.filename,s.content)})).filter(s=>s.text.trim());
      setFolder(await invoke<string>("export_agent_connection",{project:project.id,sources}));
    } catch {setError("Could not prepare this project. Add readable sources and try again.");}
  }
  async function open() {
    const m=/^cwa\/(\d+)\/(\d+)\/([a-f0-9]{64})\/(\d+)\/(\d+)$/.exec(citation.trim());
    const source=project.sources?.find(s=>s.id===Number(m?.[2]));
    if(m && source && Number(m[1])===project.id) {
      const text=visibleSourceText(source.filename,source.content);
      const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
      const version=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
      const start=Number(m[4]),end=Number(m[5]);
      if(m[3]===version && start<end && end<=text.length) {onSource(source.id,text.slice(start,end));setError("");return;}
    }
    setError("This citation does not match the current project source.");
  }
  return <section>
    <h3>Project access through MCP</h3>
    <p>Prepare a read-only snapshot of this project's sources for your web connector. Connected models can read this snapshot. Prepare it again after changing sources.</p>
    <button type="button" onClick={()=>void prepare()}>Prepare project connection</button>
    {folder && <><p>Use this server file with your official tunnel client.</p><code style={{overflowWrap:"anywhere"}}>{folder}\project-mcp.mjs</code></>}
    <label>Source citation<input value={citation} onChange={e=>setCitation(e.target.value)} placeholder="Paste a cwa/ citation" /></label>
    <button type="button" disabled={!citation.trim()} onClick={()=>void open()}>Open cited source</button>
    <p role="status">{error}</p>
  </section>;
}

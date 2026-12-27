import {useEffect,useRef,useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {visibleSourceText} from "../sources/SourceReader";
import type {Project} from "./context";

export default function WebProject({project,onSource}:{project:Project;onSource:(id:number,text:string)=>void}) {
  const [id,setId]=useState("");
  const [key,setKey]=useState("");
  const [busy,setBusy]=useState(false);
  const [state,setState]=useState("idle");
  const [activeProject,setActiveProject]=useState<number|null>(null);
  const [error,setError]=useState("");
  const [citation,setCitation]=useState("");
  // Bumped around connect and disconnect so an older status reply cannot undo them.
  const generation=useRef(0);
  useEffect(()=>{
    let mounted=true;
    void invoke<string>("saved_tunnel_id",{project:project.id}).then(id=>{if(mounted)setId(current=>current||id);}).catch(()=>{});
    async function poll(){
      const started=generation.current;
      try {
        const status=await invoke<{state:string;project:number|null}>("tunnel_status");
        if(!mounted||started!==generation.current)return;
        setState(status.state);setActiveProject(status.project);
        if(status.state==="failed"&&status.project===project.id)setError("The client stopped. Check the key and its Tunnels Read and Use permissions, then reconnect.");
      } catch {if(mounted)setError("Could not check the tunnel status.");}
    }
    void poll();const timer=window.setInterval(()=>void poll(),3000);
    return ()=>{mounted=false;clearInterval(timer);};
  },[]);
  const active=state==="ready"||state==="starting";
  const sources=(project.sources??[]).map(s=>({id:s.id,filename:s.filename,text:visibleSourceText(s.filename,s.content)})).filter(s=>s.text.trim());
  async function connect(){
    setBusy(true);setError("");generation.current++;
    try {
      await invoke("connect_tunnel",{project:project.id,sources,id,key});
      generation.current++;
      setState("starting");setActiveProject(project.id);setKey("");
    } catch(e){setError(typeof e==="string"?e:"Could not connect.");}
    finally{setBusy(false);}
  }
  async function disconnect(){
    setBusy(true);
    generation.current++;
    try{await invoke("disconnect_tunnel");generation.current++;setState("idle");setError("");}
    catch{setError("Could not disconnect.");}finally{setBusy(false);}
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
    <h3>Connect this project to ChatGPT</h3>
    <p>ChatGPT can search and read a snapshot of the {sources.length} readable sources in this project. Reconnect after changing a source.</p>
    <label>OpenAI tunnel ID<input value={id} disabled={(active&&activeProject===project.id)||busy} onChange={e=>setId(e.target.value)} placeholder="tunnel_…" spellCheck={false}/></label>
    <button type="button" disabled={busy||!id.trim()||(active && activeProject===project.id)} onClick={async()=>{try{await invoke("save_project_tunnel",{project:project.id,id});setError("Tunnel ID saved for this project.");}catch(e){setError(String(e));}}}>Save project tunnel ID</button>
    <label>Tunnel runtime API key<input type="password" value={key} disabled={active||busy} onChange={e=>setKey(e.target.value)} autoComplete="off" placeholder="Paste your OpenAI tunnel key here" /></label>
    <small>Requires Tunnels Read and Use. The key lasts for this connection.</small>
    {active ? <button type="button" disabled={busy} onClick={()=>void disconnect()}>{activeProject===project.id?"Disconnect tunnel":"Disconnect other project"}</button> :
      <button type="button" disabled={busy||!id.trim()||!key.trim()||!sources.length} onClick={()=>void connect()}>Connect project to ChatGPT</button>}
    <p role="status">{activeProject!==null&&activeProject!==project.id&&active?"Another project is connected.":state==="ready"?"Tunnel ready. Open ChatGPT Plugins and select this tunnel.":state==="starting"?"Waiting for OpenAI. If this persists, check the key permissions and reconnect.":!sources.length?"Add a readable source to connect.":"Disconnected"}</p>
    <label>Source citation<input value={citation} onChange={e=>setCitation(e.target.value)} placeholder="Paste a cwa/ citation" /></label>
    <button type="button" disabled={!citation.trim()} onClick={()=>void open()}>Open cited source</button>
    <p role="status">{error}</p>
  </section>;
}

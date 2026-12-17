import Modal from "../components/Modal";
import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { visibleSourceText } from "../sources/SourceReader";
import type { Project } from "./context";

export default function AgentConnection({ project, onSource, agent, onClose }: {
  agent: "codex" | "claude"; onClose: () => void; project: Project; onSource: (id: number, query: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [folder, setFolder] = useState("");
  const [message, setMessage] = useState("");
  const [citation, setCitation] = useState("");
  async function connect() {
    try {
      const sources = (project.sources ?? []).map(s => ({
        id: s.id, filename: s.filename, text: visibleSourceText(s.filename, s.content)
      })).filter(s => s.text.trim());
      setFolder(await invoke<string>("export_agent_connection", { project: project.id, sources }));
      setMessage("");
    } catch (error) { setMessage(String(error)); }
  }
  async function open() {
    const match = /^cwa\/(\d+)\/(\d+)\/([0-9a-f]{64})\/(\d+)\/(\d+)$/.exec(citation.trim());
    const source = project.sources?.find(s => s.id === Number(match?.[2]));
    if (match && source && Number(match[1]) === project.id) {
      const text = visibleSourceText(source.filename, source.content);
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      const version = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("");
      const start = Number(match[4]), end = Number(match[5]);
      if (version === match[3] && start < end && end <= text.length) {
        setMessage(""); onSource(source.id, text.slice(start,end)); onClose(); return;
      }
    }
    setMessage("This citation does not match a current passage in this project.");
  }
  const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
  return <Modal dialogRef={dialog} titleId="cli-title" title={agent === "codex" ? "Connect Codex CLI" : "Connect Claude Code"} closeLabel="Close setup" onClose={onClose} dismissOnBackdrop>
    <div className="cli-setup">
    <p>Create a local snapshot of this project's readable sources. A connected agent can send passages to its model. Create a fresh connection after editing sources.</p>
    <button onClick={connect}>Prepare connection</button>
    {folder && <><p>Run one command in PowerShell with Node.js and your signed-in CLI on PATH.</p>
      {agent === "claude" && <label>PowerShell command<textarea readOnly value={"claude --strict-mcp-config --mcp-config " + quote(folder + "\\claude.json")} /></label>}
      {agent === "codex" && <label>PowerShell command<textarea readOnly value={"codex -c " + quote('mcp_servers.courseworkagent.command="node"') + " -c " + quote("mcp_servers.courseworkagent.args=" + JSON.stringify([folder+"\\project-mcp.mjs"]))} /></label>}
      <p>Close the CLI and delete this snapshot folder when finished.</p><code>{folder}</code></>}
    <label>Passage citation<input value={citation} onChange={e => setCitation(e.target.value)} placeholder="Paste the citation from your agent" /></label>
    <button disabled={!citation.trim()} onClick={open}>Open passage</button>
    <p role="status">{message}</p></div></Modal>;
}

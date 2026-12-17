import Modal from "../components/Modal";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { visibleSourceText } from "../sources/SourceReader";
import type { Project } from "./context";

export default function AgentConnection({ project, onSource, agent, onClose }: {
  agent: "codex" | "claude"; onClose: () => void; project: Project; onSource: (id: number, query: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [account, setAccount] = useState<"checking" | "ready" | "login" | "unavailable">("checking");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const signedIn = await invoke<boolean>("cli_signed_in", { agent });
        if (active) setAccount(signedIn ? "ready" : "login");
      } catch (err) {
        if (active) { setAccount("unavailable"); setMessage(String(err)); }
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [agent]);
  const [message, setMessage] = useState("");
  const [citation, setCitation] = useState("");
  async function connect(deviceAuth = false) {
    setBusy(true);
    try {
      if (account === "login") {
        await invoke("open_agent_cli", { agent, folder: null, deviceAuth });
        setMessage(deviceAuth ? "Follow the instructions in the Codex window, then return here." : "Keep the CLI window open until you finish browser sign-in.");
        return;
      }
      const sources = (project.sources ?? []).map(s => ({
        id: s.id, filename: s.filename, text: visibleSourceText(s.filename, s.content)
      })).filter(s => s.text.trim());
      const folder = await invoke<string>("export_agent_connection", { project: project.id, sources });
      await invoke("open_agent_cli", { agent, folder });
      setMessage("Opened the CLI with this project connected.");
    } catch (error) { setMessage(String(error)); } finally { setBusy(false); }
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
  return <Modal dialogRef={dialog} titleId="cli-title" title={agent === "codex" ? "Connect Codex CLI" : "Connect Claude Code"} closeLabel="Close setup" onClose={onClose} dismissOnBackdrop>
    <div className="cli-setup">
    <p>Create a local snapshot of this project's readable sources. A connected agent can send passages to its model. Create a fresh connection after editing sources.</p>
    <p>{account === "ready" ? "Signed in on this device" : account === "checking" ? "Checking your CLI…" : account === "login" ? "Sign in with your existing account." : "CLI unavailable"}</p>
    <button className="btn btn-primary" disabled={busy || account === "checking" || account === "unavailable"} onClick={() => void connect()}>{account === "login" ? "Sign in" : "Open CLI with project"}</button>
    {agent === "codex" && account === "login" && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void connect(true)}>Sign in with a device code</button>}
    <label>Passage citation<input value={citation} onChange={e => setCitation(e.target.value)} placeholder="Paste the citation from your agent" /></label>
    <button disabled={!citation.trim()} onClick={open}>Open passage</button>
    <p role="status">{message}</p></div></Modal>;
}

import { decisionQuestion } from "./decisionQuestion";
import { useEffect, useRef, useState } from "react";
import { assignmentContext, buildRequest } from "./context";
import type { SavedRun, WorkDoc } from "../types";
import type { Project } from "./context";
import { localChat } from "./ollama";
import type { Provider } from "./ollama";

const stages = [
  { name: "Planner", task: "Propose a short work plan based on the supplied brief. List deliverables and identify the first decision." },
  { name: "Specialist", task: "Develop practical steps for carrying out the proposed plan. Flag missing inputs. Produce guidance for the student to use." },
  { name: "Reviewer", task: "Independently check the proposed plan and specialist guidance against the brief. Identify missing requirements and the next action. Do not assign a grade to work that has not been produced." },
];

export default function GuidedRun({ project, provider, model, disabled, onSource, saved, onSave, onKeep, documents, onApply }: {
  project: Project; provider: Provider; model: string; disabled: boolean;
  documents: WorkDoc[];
  onApply: (id: number, expectedBody: string, body: string) => void;
  onKeep: (proposal: string) => void; saved?: SavedRun; onSave: (run: SavedRun) => void;
  onSource: (id: number, query: string) => void;
}) {
  const [results, setResults] = useState<string[]>(saved?.outputs ?? []);
  const [state, setState] = useState<"idle" | "running" | "paused" | "cancelled" | "failed" | "done" | "decision">(saved?.status === "cancelled" ? "cancelled" : saved?.outputs.length === 3 ? "done" : saved?.status ?? "idle");
  const [autonomous, setAutonomous] = useState(saved?.autonomous ?? false);
  const [targetId, setTargetId] = useState("");
  const target = saved?.target;
  const stale = target && documents.find(doc => doc.id === target.id)?.body !== target.body;
  const [answer, setAnswer] = useState("");
  const checkpoint = useRef(saved);
  const [error, setError] = useState("");
  const stop = useRef<"pause" | "cancel" | null>(null);
  const pinned = useRef(saved ? { provider: saved.provider, model: saved.model } : { provider, model });
  const evidence = useRef<Awaited<ReturnType<typeof assignmentContext>>>([]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop.current = "cancel"; };
  }, []);

  async function run(restart: boolean, decision?: string) {
    if ((restart && disabled) || state === "running") return;
    const automatic = restart ? autonomous : checkpoint.current?.autonomous ?? false;
    const original = documents.find(doc => String(doc.id) === targetId);
    const baseline = restart ? (original && {id: original.id, body: original.body}) : checkpoint.current?.target;
    let proposals = restart ? undefined : checkpoint.current?.proposals;
    const completed = restart ? [] : [...results];
    if (restart) { pinned.current = { provider, model }; setResults([]); }
    stop.current = null;
    setError("");
    setState("running");
    try {
      const fingerprint = JSON.stringify([project.title, project.institution, project.module, project.sources?.map(s => [s.id, s.filename, s.content])]);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprint));
      const revision = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
      if (!restart && checkpoint.current?.revision !== revision) throw new Error("The project sources changed. Start a new run to use them.");
      const question = checkpoint.current?.question ?? "";
      const choice = restart ? "" : decision ?? checkpoint.current?.decision ?? "";
      function save(status: SavedRun["status"], prompt: string) {
        const next = { ...pinned.current, status, target: baseline, autonomous: automatic, proposals, outputs: [...completed], decision: choice, question: prompt, revision };
        checkpoint.current = next;
        onSave(next);
      }
      if (!mounted.current) return;
      if (stop.current === "cancel") { setState("cancelled"); return; }
      if (restart || !evidence.current.length) evidence.current = await assignmentContext(project, "Summarize the brief, deliverables, requirements, rubric and deadlines");
      if (!evidence.current.length) throw new Error("Add a readable brief before starting a run.");
      if (!mounted.current) return;
      if (stop.current === "cancel") { setState("cancelled"); return; }
      save("paused", restart ? "" : question);
      while (completed.length < stages.length && !stop.current) {
        const prior = completed.map((text, i) => stages[i].name + "\n" + text.slice(0, 1100)).join("\n\n");
        const content = stages[completed.length].task + "\nKeep your response below 170 words. Cite the source filenames." +
          (choice ? "\n\nStudent direction: " + choice : "") +
          (completed.length === 0 ? "\nEnd with one line beginning DECISION: followed by a question if a choice would materially change the plan. If the brief fixes the choice, omit that line." + (automatic ? " If there is a choice, state a reversible assumption and proceed." : "") : "") +
          (prior ? "\n\nEarlier agent output for review, which may contain mistakes:\n" + prior : "");
        const request = buildRequest(project, [{ role: "user", content }], evidence.current);
        const { provider: selected, model: selectedModel } = pinned.current;
        let reply: string;
        if (completed.length === 1) {
          proposals = await Promise.all(["implementation steps", "requirements and risks"].map(focus =>
            localChat(selected, selectedModel, request.system, [{ role: "user", content: content + "\nFocus on " + focus + "." + (baseline ? "\nPropose a complete replacement for this Work document:\n" + baseline.body.slice(0, 3000) : "") }])));
          reply = proposals.join("\n\n");
        } else {
          reply = await localChat(selected, selectedModel, request.system, request.messages);
        }
        if (!mounted.current) return;
        if (stop.current === "cancel") break;
        completed.push(reply);
        setResults([...completed]);
        const prompt = completed.length === 1 ? decisionQuestion(reply, automatic) : undefined;
        if (prompt) {
          save("decision", prompt.slice(0, 500));
          setState("decision");
          return;
        }
        save("paused", question);
      }
      if (stop.current === "cancel") save("cancelled", question);
      setState(stop.current === "cancel" ? "cancelled" : completed.length === stages.length ? "done" : "paused");
    } catch (err) {
      if (!mounted.current) return;
      if (stop.current === "cancel") { setState("cancelled"); return; }
      setError(err instanceof Error ? err.message : "The local run failed.");
      setState("failed");
    }
  }

  return <section className="guided-run" aria-label="Guided agent run">
    <h2>Guided agent run</h2>
    <p>Turn your brief into a plan, practical steps and a review.</p>
    <ol>{stages.map((stage, i) => <li key={stage.name}>
      <details open={!!results[i]}>
        <summary>{stage.name}<span>{results[i] ? "Complete" : state === "running" && i === results.length ? "Working" : "Waiting"}</span></summary>
        {results[i] && <p>{results[i]}</p>}
      </details>
    </li>)}</ol>
    {state === "decision" && <div className="guided-decision">
      <p><strong>Planner asks</strong></p>
      <p>{checkpoint.current?.question}</p>
      <label>Your answer<textarea maxLength={500} value={answer} onChange={event => setAnswer(event.target.value)} /></label>
      <button className="btn btn-primary btn-small" disabled={!answer.trim()} onClick={() => void run(false, answer.trim())}>Send answer</button>
    </div>}
    {saved?.decision && <p><strong>Your decision</strong> {saved.decision}</p>}
    {state !== "running" && state !== "decision" && <label>New run mode <select value={autonomous ? "autonomous" : "guided"} onChange={e => setAutonomous(e.target.value === "autonomous")}>
      <option value="guided">Guided</option><option value="autonomous">Autonomous</option>
    </select></label>}
    {state !== "running" && state !== "decision" && <label>Work document <select value={targetId} onChange={e => setTargetId(e.target.value)}>
      <option value="">New proposals</option>
      {documents.map(doc => <option key={doc.id} value={doc.id}>{doc.title}</option>)}
    </select></label>}
    {stale && state === "done" && <p role="status">The document changed. Save either proposal as a copy or start a new run.</p>}
    {state === "done" && saved?.proposals?.map((proposal, index) => <details key={index}>
      <summary>{index === 0 ? "Implementation proposal" : "Requirements proposal"}</summary>
      <p>{proposal}</p>
      {target && <button className="btn btn-secondary btn-small" disabled={stale}
        onClick={() => onApply(target.id, target.body, proposal)}>Apply to Work document</button>}
      <button className="btn btn-secondary btn-small" onClick={() => onKeep(proposal)}>Save a copy in Work</button>
    </details>)}
    <div className="guided-actions">
      {state === "running" ? <>
        <button className="btn btn-secondary btn-small" onClick={() => { stop.current = "pause"; }}>Pause after this step</button>
        <button className="btn btn-secondary btn-small" onClick={() => { stop.current = "cancel"; }}>Cancel after this step</button>
      </> : <>
        <button className="btn btn-primary btn-small" disabled={disabled} onClick={() => void run(true)}>{state === "idle" ? "Start guided run" : "Start new run"}</button>
        {(state === "paused" || state === "failed") && <button className="btn btn-secondary btn-small" disabled={!checkpoint.current} onClick={() => void run(false)}>Resume run</button>}
      </>}
    </div>
    <p role="status">{error || (state === "idle" ? (disabled ? "Connect a local model to start." : "") : "Run " + state)}</p>
    {!!results.length && <div className="ap-context">
      {evidence.current.map(p => <button className="ap-context-item" key={p.sourceId + "-" + p.start}
        onClick={() => onSource(p.sourceId, p.excerpt.slice(0, 160))}>{p.filename}</button>)}
    </div>}
  </section>;
}

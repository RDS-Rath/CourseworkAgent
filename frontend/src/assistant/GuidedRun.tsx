import { useEffect, useRef, useState } from "react";
import { assignmentContext, buildRequest } from "./context";
import type { Project } from "./context";
import { localChat } from "./ollama";
import type { Provider } from "./ollama";

const stages = [
  { name: "Planner", task: "Propose a short work plan based on the supplied brief. List deliverables and identify the first decision." },
  { name: "Specialist", task: "Develop practical steps for carrying out the proposed plan. Flag missing inputs. Produce guidance for the student to use." },
  { name: "Reviewer", task: "Independently check the proposed plan and specialist guidance against the brief. Identify missing requirements and the next action. Do not assign a grade to work that has not been produced." },
];

export default function GuidedRun({ project, provider, model, disabled, onSource }: {
  project: Project; provider: Provider; model: string; disabled: boolean;
  onSource: (id: number, query: string) => void;
}) {
  const [results, setResults] = useState<string[]>([]);
  const [state, setState] = useState<"idle" | "running" | "paused" | "cancelled" | "failed" | "done">("idle");
  const [error, setError] = useState("");
  const stop = useRef<"pause" | "cancel" | null>(null);
  const pinned = useRef({ provider, model });
  const evidence = useRef<Awaited<ReturnType<typeof assignmentContext>>>([]);
  useEffect(() => { stop.current = null; return () => { stop.current = "cancel"; }; }, []);

  async function run(restart: boolean) {
    if (disabled || state === "running") return;
    const completed = restart ? [] : [...results];
    if (restart) { pinned.current = { provider, model }; setResults([]); }
    stop.current = null;
    setError("");
    setState("running");
    try {
      if (restart || !evidence.current.length) evidence.current = await assignmentContext(project, "Summarize the brief, deliverables, requirements, rubric and deadlines");
      if (!evidence.current.length) throw new Error("Add a readable brief before starting a run.");
      while (completed.length < stages.length && !stop.current) {
        const prior = completed.map((text, i) => stages[i].name + "\n" + text.slice(0, 1100)).join("\n\n");
        const content = stages[completed.length].task + "\nKeep your response below 170 words. Cite the source filenames." +
          (prior ? "\n\nEarlier agent output for review, which may contain mistakes:\n" + prior : "");
        const request = buildRequest(project, [{ role: "user", content }], evidence.current);
        const { provider: selected, model: selectedModel } = pinned.current;
        const reply = await localChat(selected, selectedModel, request.system, request.messages);
        if (stop.current === "cancel") break;
        completed.push(reply);
        setResults([...completed]);
      }
      setState(stop.current === "cancel" ? "cancelled" : completed.length === stages.length ? "done" : "paused");
    } catch (err) {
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
    <div className="guided-actions">
      {state === "running" ? <>
        <button className="btn btn-secondary btn-small" onClick={() => { stop.current = "pause"; }}>Pause after this step</button>
        <button className="btn btn-secondary btn-small" onClick={() => { stop.current = "cancel"; }}>Cancel after this step</button>
      </> : <>
        <button className="btn btn-primary btn-small" disabled={disabled} onClick={() => void run(true)}>{state === "idle" ? "Start guided run" : "Start new run"}</button>
        {(state === "paused" || state === "failed") && <button className="btn btn-secondary btn-small" disabled={disabled} onClick={() => void run(false)}>Resume run</button>}
      </>}
    </div>
    <p role="status">{error || (state === "idle" ? (disabled ? "Connect a local model to start." : "") : "Run " + state)}</p>
    {!!results.length && <div className="ap-context">
      {evidence.current.map(p => <button className="ap-context-item" key={p.sourceId + "-" + p.start}
        onClick={() => onSource(p.sourceId, p.excerpt.slice(0, 160))}>{p.filename}</button>)}
    </div>}
  </section>;
}

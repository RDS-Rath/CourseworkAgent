import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { assignmentContext, buildRequest } from "./context";
import type { Project } from "./context";
import { MAX_TARGET_CHARS, STAGES, projectRevision, runStages } from "./coordinator";
import type { RunControl, RunOutcome } from "./coordinator";
import { localChat } from "./ollama";
import type { Provider } from "./ollama";
import type { SavedRun, WorkDoc } from "../types";

type RunState = "idle" | "running" | "failed" | RunOutcome;

/** Longest answer the planner accepts. Planner questions are cut to the same length. */
export const DECISION_LIMIT = 500;

/** "awaiting" sends the chat composer to the planner. "sending" means an answer is in flight. */
export type DecisionMode = "none" | "awaiting" | "sending";

export interface GuidedRunHandle {
  /** Resumes the run with the answer. Resolves true only once the answer is recorded. */
  answer: (text: string) => Promise<boolean>;
}

interface GuidedRunProps {
  project: Project; provider: Provider; model: string; disabled: boolean;
  documents: WorkDoc[];
  onApply: (id: number, expectedBody: string, body: string) => void;
  onKeep: (proposal: string) => void; saved?: SavedRun; onSave: (run: SavedRun) => void;
  onSource: (id: number, query: string) => void;
  onDecisionMode: (mode: DecisionMode) => void;
}

function restoredState(saved?: SavedRun): RunState {
  if (!saved) return "idle";
  if (saved.status !== "cancelled" && saved.outputs.length === STAGES.length) return "done";
  return saved.status;
}

const GuidedRun = forwardRef<GuidedRunHandle, GuidedRunProps>(function GuidedRun({
  project, provider, model, disabled, documents, onApply, onKeep, saved, onSave, onSource, onDecisionMode,
}, handle) {
  const [results, setResults] = useState<string[]>(saved?.outputs ?? []);
  const [state, setState] = useState<RunState>(() => restoredState(saved));
  const [autonomous, setAutonomous] = useState(saved?.autonomous ?? false);
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const [answering, setAnswering] = useState(false);
  const answerInFlight = useRef(false);
  const checkpoint = useRef(saved);
  const control = useRef<(RunControl & { abort: () => void }) | null>(null);
  const evidence = useRef<Awaited<ReturnType<typeof assignmentContext>>>([]);
  const mounted = useRef(true);
  const target = saved?.target;
  const stale = target && documents.find(doc => doc.id === target.id)?.body !== target.body;
  const hosted = provider === "openai" || provider === "anthropic";
  const mode: DecisionMode = answering ? "sending" : state === "decision" ? "awaiting" : "none";

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; control.current?.abort(); };
  }, []);

  useEffect(() => {
    onDecisionMode(mode);
    return () => onDecisionMode("none");
  }, [mode, onDecisionMode]);

  // Called by the chat composer. Resumes the run instead of starting a chat reply.
  useImperativeHandle(handle, () => ({
    async answer(text: string): Promise<boolean> {
      const decision = text.trim();
      if (answerInFlight.current || state !== "decision" || !decision || decision.length > DECISION_LIMIT) return false;
      answerInFlight.current = true;
      setAnswering(true);
      try {
        await run(false, decision);
      } finally {
        answerInFlight.current = false;
        if (mounted.current) setAnswering(false);
      }
      return checkpoint.current?.decision === decision;
    },
  }));

  function save(run: SavedRun) {
    // Leaving the view keeps the last checkpoint so the run can be resumed.
    if (!mounted.current) return;
    checkpoint.current = run;
    setResults(run.outputs);
    onSave(run);
  }

  async function run(restart: boolean, decision?: string) {
    if (control.current || (restart && (disabled || !model))) return;
    const previous = checkpoint.current;
    if (!restart && !previous) return;
    const original = documents.find(doc => String(doc.id) === targetId);
    const abort = new AbortController();
    const current = { pause: false, signal: abort.signal, abort: () => abort.abort() };
    control.current = current;
    setError("");
    setStopping(false);
    setState("running");
    if (restart) setResults([]);
    try {
      const revision = await projectRevision(project);
      if (!restart && previous!.revision !== revision) throw new Error("The project sources changed. Start a new run to use them.");
      if (restart || !evidence.current.length) evidence.current = await assignmentContext(project, "Summarize the brief, deliverables, requirements, rubric and deadlines");
      if (!evidence.current.length) throw new Error("Add a readable brief before starting a run.");
      if (!mounted.current) return;
      const start: SavedRun = restart
        ? {
            provider, model, revision, autonomous, status: "paused", outputs: [], decision: "", question: "",
            target: original && original.body.length <= MAX_TARGET_CHARS ? { id: original.id, body: original.body } : undefined,
          }
        : { ...previous!, decision: decision ?? previous!.decision };
      const system = buildRequest(project, [], evidence.current).system;
      // An answer is recorded only after a step that follows it has completed. Until then
      // the question stays open, so a failed, paused or cancelled answer is never kept.
      const persist: (next: SavedRun) => void = decision === undefined || !previous ? save : next => {
        if (next.outputs.length > previous.outputs.length) { save(next); return; }
        save(next.status === "cancelled"
          ? { ...next, decision: previous.decision }
          : { ...next, status: "decision", decision: previous.decision, question: previous.question });
      };
      const outcome = await runStages(
        start,
        content => localChat(start.provider, start.model, system, [{ role: "user", content }]),
        persist,
        current,
      );
      if (mounted.current) setState(outcome === "paused" && checkpoint.current?.status === "decision" ? "decision" : outcome);
    } catch (err) {
      if (!mounted.current) return;
      if (abort.signal.aborted) { setState("cancelled"); return; }
      setError(err instanceof Error ? err.message : "The run failed.");
      setResults(checkpoint.current?.outputs ?? []);
      // An unanswered question stays on screen.
      setState(checkpoint.current?.status === "decision" ? "decision" : "failed");
    } finally {
      control.current = null;
    }
  }

  function cancelStopped() {
    if (checkpoint.current) save({ ...checkpoint.current, status: "cancelled" });
    setError("");
    setState("cancelled");
  }

  const resumable = (state === "paused" || state === "failed") && !!checkpoint.current
    && checkpoint.current.status !== "cancelled" && checkpoint.current.outputs.length < STAGES.length;

  return <section className="guided-run" aria-label="Agent run">
    <h2>Agent run</h2>
    <p>Turn your brief into a plan, practical steps and a review.</p>
    {hosted && <p>A run makes four requests to the selected provider on your API billing.</p>}
    <ol>{STAGES.map((stage, i) => <li key={stage.name}>
      <details open={!!results[i]}>
        <summary>{stage.name}<span>{results[i] ? "Complete" : state === "running" && i === results.length ? "Working" : "Waiting"}</span></summary>
        {results[i] && <p>{results[i]}</p>}
      </details>
    </li>)}</ol>
    {state === "decision" && <div className="guided-decision">
      <p><strong>Planner asks</strong></p>
      <p>{checkpoint.current?.question}</p>
      <p>Answer in the chat box below and press Send. Up to {DECISION_LIMIT} characters.</p>
    </div>}
    {saved?.decision && state !== "running" && <p><strong>Your decision</strong> {saved.decision}</p>}
    {state !== "running" && <label>New run mode <select value={autonomous ? "autonomous" : "guided"} onChange={e => setAutonomous(e.target.value === "autonomous")}>
      <option value="guided">Guided</option><option value="autonomous">Autonomous</option>
    </select></label>}
    {state !== "running" && <label>Work document <select value={targetId} onChange={e => setTargetId(e.target.value)}>
      <option value="">New proposals</option>
      {documents.map(doc => <option key={doc.id} value={doc.id} disabled={doc.body.length > MAX_TARGET_CHARS}>
        {doc.title}{doc.body.length > MAX_TARGET_CHARS ? " (too long to revise)" : ""}
      </option>)}
    </select></label>}
    {stale && state === "done" && <p role="status">The document changed. Save either proposal as a copy or start a new run.</p>}
    {state === "done" && saved?.proposals?.map((proposal, index) => <details key={index}>
      <summary>{index === 0 ? "Implementation proposal" : "Requirements proposal"}</summary>
      <p>{proposal}</p>
      {target && <button type="button" className="btn btn-secondary btn-small" disabled={stale}
        onClick={() => onApply(target.id, target.body, proposal)}>Apply to Work document</button>}
      <button type="button" className="btn btn-secondary btn-small" onClick={() => onKeep(proposal)}>Save a copy in Work</button>
    </details>)}
    <div className="guided-actions">
      {state === "running" ? <>
        <button type="button" className="btn btn-secondary btn-small" disabled={stopping}
          onClick={() => { if (control.current) { control.current.pause = true; setStopping(true); } }}>Pause after this step</button>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => control.current?.abort()}>Cancel run</button>
      </> : <>
        <button type="button" className="btn btn-primary btn-small" disabled={disabled} onClick={() => void run(true)}>{state === "idle" ? "Start run" : "Start new run"}</button>
        {resumable && <button type="button" className="btn btn-secondary btn-small" onClick={() => void run(false)}>Resume run</button>}
        {(resumable || state === "decision") && <button type="button" className="btn btn-secondary btn-small" onClick={cancelStopped}>Cancel run</button>}
      </>}
    </div>
    <p role="status">{error || (state === "idle" ? (disabled ? "Connect a model to start." : "")
      : state === "decision" ? (disabled ? "Connect a model to send your answer." : "Waiting for your answer.")
      : stopping && state === "running" ? "Pausing after this step" : "Run " + state)}</p>
    {state !== "idle" && saved && <p>Model: {saved.model}</p>}
    {!!results.length && <div className="ap-context">
      {evidence.current.map(p => <button type="button" className="ap-context-item" key={p.sourceId + "-" + p.start}
        onClick={() => onSource(p.sourceId, p.excerpt.slice(0, 160))}>{p.filename}</button>)}
    </div>}
  </section>;
});

export default GuidedRun;

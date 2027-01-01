import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { STEP_TIMEOUT_MS, bounded } from "./coordinator";
import { generateDeliverable } from "./generateDeliverable";
import type { GeneratedDeliverable } from "./generateDeliverable";
import type { Project } from "./context";
import { localChat } from "./ollama";
import type { Provider } from "./ollama";
import { MAX_REQUIREMENTS_CHARS, deliverableConflict } from "../deliverable";
import type { Deliverable } from "../deliverable";
import DiffView from "../components/DiffView";
import type { WorkDoc } from "../types";

interface DeliverablePanelProps {
  project: Project;
  documents: WorkDoc[];
  activeDocId: number | null;
  provider: Provider;
  model: string;
  disabled: boolean;
  onAccept: (proposal: Deliverable) => void;
}

export default function DeliverablePanel({ project, documents, activeDocId, provider, model, disabled, onAccept }: DeliverablePanelProps) {
  const [filename, setFilename] = useState("");
  const [requirements, setRequirements] = useState("");
  const [proposal, setProposal] = useState<GeneratedDeliverable | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const hosted = provider === "openai" || provider === "anthropic";

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { previewRef.current?.scrollIntoView({ block: "nearest" }); }, [proposal]);

  const conflict = proposal ? deliverableConflict(documents, proposal) : null;
  const unchanged = !!proposal?.base && proposal.base.body === proposal.body;

  async function generate(event: FormEvent) {
    event.preventDefault();
    if (busy || disabled || !model) return;
    const abort = new AbortController();
    abortRef.current = abort;
    setBusy(true);
    setError("");
    setStatus("");
    setProposal(null);
    try {
      const next = await bounded(generateDeliverable(
        { project, documents, activeDocId, filename: filename.trim(), requirements },
        (system, messages) => localChat(provider, model, system, messages, true),
        {
          followUp: !hosted,
          signal: abort.signal,
          onFollowUp: () => setStatus("The first draft is thin. Asking the local model once more."),
        },
        // Room for both local requests, so a slow follow-up cannot discard the first draft.
      ), hosted ? STEP_TIMEOUT_MS : STEP_TIMEOUT_MS * 2 + 10_000, abort.signal);
      if (!abort.signal.aborted) {
        setStatus("");
        setProposal(next);
      }
    } catch (err) {
      if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "The file could not be generated.");
    } finally {
      if (abortRef.current === abort) setBusy(false);
    }
  }

  function cancel() {
    abortRef.current?.abort();
    setBusy(false);
    setStatus("Cancelled. A request already sent may still finish, and its reply is ignored.");
  }

  function accept() {
    if (!proposal || conflict) return;
    onAccept(proposal);
    setStatus(`Saved ${proposal.filename} to Work.`);
    setProposal(null);
  }

  return <details className="guided-run" data-testid="deliverable-panel">
    <summary data-testid="deliverable-toggle">Generate deliverable</summary>
    <form className="deliverable-form" onSubmit={generate}>
      <label>File name
        <input data-testid="deliverable-filename" value={filename} disabled={busy} spellCheck={false}
          placeholder="report.docx, slides.pptx, notebook.ipynb" onChange={event => setFilename(event.target.value)} />
      </label>
      <label>Requirements
        <textarea data-testid="deliverable-requirements" rows={4} value={requirements} disabled={busy}
          maxLength={MAX_REQUIREMENTS_CHARS} placeholder="Describe what the file needs to contain"
          onChange={event => setRequirements(event.target.value)} />
      </label>
      <p>Word reports, PowerPoint decks, code, notebooks and text files. A file with the same name in Work is revised.
        {!project.sources?.length && " This project has no sources, so only your requirements are used."}
        {hosted && " Generating sends project passages and the current file to the provider on your API billing."}</p>
      <div className="guided-actions">
        <button type="submit" className="btn btn-primary btn-small" data-testid="deliverable-generate"
          disabled={busy || disabled || !model || !filename.trim() || !requirements.trim()}>
          {busy ? "GeneratingÃ¢â‚¬Â¦" : "Generate preview"}
        </button>
        {busy && <button type="button" className="btn btn-secondary btn-small" data-testid="deliverable-cancel" onClick={cancel}>Cancel</button>}
      </div>
    </form>
    {!model && <p>Connect a model to generate a file.</p>}
    {error && <p className="ap-error" role="alert" data-testid="deliverable-error">{error}</p>}
    <p role="status" data-testid="deliverable-status">{status}</p>
    {proposal && <div ref={previewRef} data-testid="deliverable-preview">
      <h2>{proposal.base ? "Revision of" : "New file"} {proposal.filename}</h2>
      {proposal.warnings.map(warning => <p key={warning} className="ap-error" data-testid="deliverable-warning">{warning}</p>)}
      {proposal.review.length > 0 && <div role="alert" data-testid="deliverable-review">
        <p className="ap-error"><strong>Needs review.</strong> This draft looks incomplete:</p>
        <ul>{proposal.review.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </div>}
      {proposal.followUp && <p data-testid="deliverable-followup">{proposal.followUp}</p>}
      <p>Sources sent:{[...new Set(proposal.passages.map(passage => passage.filename))].join(", ") || "none"}</p>
      <p>Proposed file contents</p>
      <pre className="file-view" tabIndex={0} data-testid="deliverable-content">{proposal.body}</pre>
      {proposal.base && <>
        <p>Changes from the current Work file</p>
        <DiffView testId="deliverable-diff" before={proposal.base.body} after={proposal.body} />
      </>}
      {conflict && <p className="ap-error" role="alert" data-testid="deliverable-conflict">{conflict}</p>}
      <div className="guided-actions">
        <button type="button" className="btn btn-primary btn-small" data-testid="deliverable-accept"
          disabled={!!conflict || unchanged} onClick={accept}>Accept into Work</button>
        <button type="button" className="btn btn-secondary btn-small" data-testid="deliverable-discard"
          onClick={() => setProposal(null)}>Discard</button>
      </div>
    </div>}
  </details>;
}

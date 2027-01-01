import { useEffect, useMemo, useRef, useState } from "react";
import { hasBandScheme } from "./bands";
import { gradeSubmission } from "./grading";
import { assess } from "./assess";
import { readReviewFile, workReviewFile } from "./files";
import { exportSubmission, findGaps } from "./submission";
import type { ReviewFile, ReviewResult } from "./types";
import type { WorkDoc } from "../types";
import type { Project } from "../assistant/context";
import { sourceLines } from "../sources/SourceReader";
import { localChat, type Provider } from "../assistant/ollama";
import GradeCard from "./GradeCard";
import "./ReviewPanel.css";

interface Props { project: Project; documents: WorkDoc[]; provider: Provider; model: string; ready: boolean }
interface Checked { key: string; selection: string; result: ReviewResult; files: ReviewFile[] }

export default function ReviewPanel({ project, documents, provider, model, ready }: Props) {
  const sources = project.sources ?? [];
  const [briefIds, setBriefIds] = useState<number[]>(sources.length === 1 ? [sources[0].id] : []);
  const [docIds, setDocIds] = useState<number[]>([]);
  const [uploads, setUploads] = useState<ReviewFile[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [checked, setChecked] = useState<Checked>();
  const [consent, setConsent] = useState(false);
  const [generation, bump] = useState(0);
  const selectedSources = sources.filter(s => briefIds.includes(s.id));
  const selectedDocs = documents.filter(d => docIds.includes(d.id));
  const key = JSON.stringify([selectedSources.map(s => [s.id,s.content]), selectedDocs.map(d => [d.id,d.title,d.revision,d.body]),generation]);
  const selection = JSON.stringify([selectedSources.map(s=>[s.id,s.content]),docIds,generation]);
  const brief = selectedSources.map(s=>sourceLines(s.filename,s.content)).join("\n\n");
  const localChecklist = useMemo(() => !hasBandScheme(brief) && gradeSubmission(brief, []) !== null, [brief]);
  const canReview = (ready && !!model) || localChecklist;
  const lastAttempt = useRef("");
  const stale = !!checked && key !== checked.key;
  const gaps = checked && findGaps(new Set(checked.files.map(f => f.name)), checked.result).length > 0;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setConsent(false); setMessage(""); }, [key]);

  async function run(action: string, work: () => Promise<void>) {
    setBusy(action); setMessage("");
    try { await work(); }
    catch (e) { if (mounted.current) setMessage(e instanceof Error ? e.message : String(e)); }
    finally { if (mounted.current) setBusy(""); }
  }

  async function reviewSelection() {
    lastAttempt.current = key;
    await run("Checking the rubric…",async () => {
      const files = [...uploads,...await Promise.all(selectedDocs.map(workReviewFile))];
      if(new Set(files.map(f=>f.name.toLowerCase())).size!==files.length) throw Error("Choose files with distinct names.");
      const result = await assess(brief,files,(system,user)=>localChat(provider,model,system,[{role:"user",content:user}]));
      if(mounted.current){setChecked({key,selection,result,files});setConsent(false);}
    });
  }

  // Recheck edits to the same Work documents. Changing submission membership requires a new selection.
  useEffect(() => {
    if (!checked || !stale || busy || !canReview || checked.selection !== selection || lastAttempt.current === key) return;
    if (!localChecklist && (provider === "openai" || provider === "anthropic")) return;
    void reviewSelection();
  }, [key, checked, busy, canReview, selection, provider]);
  function toggle(ids: number[], id: number) { return ids.includes(id) ? ids.filter(n => n !== id) : [...ids, id]; }

  return <details className="guided-run submission-review" data-testid="submission-review">
    <summary>Rubric review and submission</summary>
    <fieldset disabled={!!busy}><legend>Brief and rubric</legend>
      {!sources.length && <p>Add your coursework instructions to Sources.</p>}
      {sources.map(s => <label key={s.id}><input type="checkbox" checked={briefIds.includes(s.id)} onChange={() => setBriefIds(toggle(briefIds,s.id))} /> {s.filename}</label>)}
    </fieldset>
    <fieldset disabled={!!busy}><legend>Files to submit</legend>
      {documents.map(d => <label key={d.id}><input type="checkbox" checked={docIds.includes(d.id)} onChange={() => setDocIds(toggle(docIds,d.id))} /> {d.title}</label>)}
      {uploads.map((f,i) => <div key={i}>{f.name} <button type="button" aria-label={"Remove "+f.name} onClick={() => {setUploads(uploads.filter((_,j) => i!==j)); bump(n=>n+1);}}>Remove</button></div>)}
      <label>Add finished files <input type="file" multiple data-testid="review-upload" onChange={event => {
        const list = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = "";
        if (!list.length) return;
        void run("Reading files…",async () => {
          if (uploads.length+list.length>20 || list.reduce((n,f)=>n+f.size,uploads.reduce((n,f)=>n+f.bytes.length,0))>20*1024*1024) throw Error("Choose up to 20 files totalling at most 20 MiB.");
          const added: ReviewFile[] = [];
          for (const file of list) added.push(await readReviewFile(file));
          if (mounted.current) { setUploads([...uploads,...added]); bump(n=>n+1); }
        }); }} /></label>
    </fieldset>
    {!localChecklist && (provider==="openai" || provider==="anthropic") && <p>Review sends the selected brief and readable file contents to your API provider and uses your billing.</p>}
    <button className="btn btn-primary btn-small" type="button" disabled={!!busy || !canReview || !selectedSources.length || !selectedDocs.length && !uploads.length} onClick={()=>void reviewSelection()}>Review selected files</button>
    {!canReview && <p>Connect a model in Settings to run a review.</p>}
    {busy && <p role="status">{busy}</p>}
    {checked && <div data-testid="review-results">
      {stale && <p role="alert">Files or instructions changed. Review again before exporting.</p>}
      <GradeCard review={checked.result} files={checked.files} />
      <h3>Required deliverables</h3>
      {!checked.result.deliverables.length && <p>No required files identified. Select the coursework brief and review again.</p>}
      {checked.result.deliverables.map((d,i)=><p key={i}><strong>{d.name}</strong> · {d.status}<br/>{d.reason}</p>)}
      {!checked.result.grade && <><h3>Rubric evidence</h3><p>Formative review of readable content. Expand a slide or passage to see the evidence.</p>{!checked.result.criteria.length && <p>No marking criteria could be read. Select the rubric and review again.</p>}
      {checked.result.criteria.map((c,i)=><section key={i}><h4>{c.name}{c.weight!==null && " · "+c.weight+"%"} · {c.status}</h4>
        <p>{c.explanation}</p>
        {c.evidence.map((e,j)=><details key={j}><summary>{e.filename} · {e.location}</summary><blockquote>{e.quote}</blockquote></details>)}
      </section>)}
      </>}
      <h3>Submission ZIP</h3>
      <p>{checked.files.map(f=>f.name).join(", ")}</p>
      {gaps && <label><input type="checkbox" checked={consent} disabled={stale || !!busy} onChange={e=>setConsent(e.target.checked)} /> Export with the listed gaps</label>}
      <button className="btn btn-secondary btn-small" type="button" disabled={!!busy || stale || !!gaps && !consent} onClick={()=>void run("Exporting…",async()=>{
        const path=await exportSubmission(checked.files,checked.result);
        if(mounted.current)setMessage("Saved to "+path);
      })}>Export submission ZIP</button>
    </div>}
    {!!message && <p role="status" data-testid="review-message">{message}</p>}
  </details>;
}

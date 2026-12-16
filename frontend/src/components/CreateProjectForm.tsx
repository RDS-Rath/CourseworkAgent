import { useEffect, useMemo, useRef, useState } from "react";
import { FilePlus, FileText, X } from "lucide-react";
import type { AppState } from "../state";
import type { ProjectDraft } from "../types";
import { planSources, problemText, readSourceFile, SOURCE_ACCEPT } from "../sources/intake";
import type { SourceFile } from "../sources/intake";
import { suggestDetails } from "../sources/details";

import { chooseDirectory, saveDirectory, type Directory } from "../FolderBrowser";

interface Props {
  state: AppState;
  onCreate: (draft: ProjectDraft, files: SourceFile[]) => void;
  onCancel: () => void;
}

const labels = { title: "Project title", institution: "University or institution", module: "Module", dueDate: "Deadline", dueTime: "Submission time" };
export default function CreateProjectForm({ state, onCreate, onCancel }: Props) {
  const [folder,setFolder] = useState<Directory | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const [edits, setEdits] = useState<Partial<ProjectDraft>>({});
  const suggestions = useMemo(() => suggestDetails(files), [files]);
  const values = { ...suggestions, ...edits };
  const review = manual || files.length > 0;

  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onCancel]);

  async function add(selected: File[]) {
    setBusy(true);
    const errors: string[] = [];
    const accepted = [...files];
    try {
      for (const file of selected) {
        const item = await readSourceFile(file);
        if ("problem" in item) {
          errors.push(item.filename + " · " + problemText(item.problem));
          continue;
        }
        const plan = planSources(state, null, [...accepted, item]);
        for (const r of plan.rejected) errors.push(r.filename + " · " + problemText(r.problem));
        for (const r of plan.renamed) errors.push(r.from + " saved as " + r.to);
        if (!plan.rejected.length) accepted.push(plan.accepted[accepted.length]);
      }
      setFiles(accepted);
      setIssues(errors);
    } finally { setBusy(false); }
  }

  return (
    <div className="page setup-page">
      <form className="card form" aria-labelledby="create-title" onSubmit={async e => {
        e.preventDefault();
        if (!review || busy || !values.title.trim()) return;
        let folderKey: string | undefined;
        if (folder) {
          setBusy(true);
          try {folderKey = await saveDirectory(folder);} catch {setIssues(["Folder access could not be saved."]);setBusy(false);return;}
        }
        onCreate({ folderKey, title: values.title.trim(), institution: values.institution.trim(),
          module: values.module.trim(), ...(values.dueDate ? { dueDate: values.dueDate, dueTime: values.dueTime || undefined } : {}) }, files);
      }}>
        <div className="form-head">
          <h1 id="create-title">New project</h1>
          <p className="muted">{review ? "Review the details and change anything we missed." :
            "Start with your coursework brief, instructions or marking rubric."}</p>
        </div>
        <input hidden type="file" ref={picker} multiple accept={SOURCE_ACCEPT} onChange={e => {
          const selected = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (selected.length) void add(selected);
        }} />
        <button type="button" className={"brief-picker" + (review ? " compact" : "")}
          onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();if(!busy) void add(Array.from(event.dataTransfer.files));}}
          disabled={busy} onClick={() => picker.current?.click()}>
          <FilePlus size={review ? 18 : 32} aria-hidden />
          {busy ? "Reading files…" : review ? "Add files" : "Upload coursework files"}
        </button>
        {!review && <p className="muted">Drop files above or choose them from your computer. We'll look for a title, university, module and deadline on this device. PDF, Word (.docx), Excel (.xlsx), CSV, TSV, HTML, text or Markdown.</p>}
        {files.length > 0 && <div>{files.map((file, i) =>
          <div key={file.filename} className="brief-row"><FileText size={16} aria-hidden />
            <span>{file.filename}</span>
            <button className="icon-btn" type="button" aria-label={"Remove " + file.filename} disabled={busy}
              onClick={() => setFiles(files.filter((_, j) => i !== j))}><X size={16} /></button>
          </div>)}</div>}
        {!!issues.length && <div role="alert" className="field-error">{issues.map((msg,i) => <p key={i}>{msg}</p>)}</div>}
        {review && <div className="setup-fields">{(Object.keys(labels) as (keyof typeof labels)[]).map(key =>
          <div className="field" key={key}>
            <label htmlFor={"project-" + key}>{labels[key]} <span className="optional">{key === "title" ? "required" : "optional"}</span></label>
            <input id={"project-" + key} type={key === "dueDate" ? "date" : key === "dueTime" ? "time" : "text"} maxLength={120}
              required={key === "title"} value={values[key] ?? ""}
              onChange={e => setEdits({ ...edits, [key]: e.target.value })} />
            {key === "dueDate" && suggestions.evidence.length > 0 && <div className="muted brief-proof">
              {!suggestions.dueDate && <strong>Check the deadline before adding a date.</strong>}
              {suggestions.evidence.map((s,i) => <p key={i}>{s}</p>)}
            </div>}
          </div>)}</div>}
        <div><button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={async()=>{
          if(folder){setFolder(null);return;}
          try {const dir=await chooseDirectory();setFolder(dir);setManual(true);if(!values.title) setEdits({...edits,title:dir.name});}
          catch(err){if(!(err instanceof DOMException && err.name==="AbortError"))setIssues(["The folder picker could not open."]);}
        }}>{folder ? "Unlink " + folder.name : "Link a local folder…"}</button></div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          {review ? <button type="submit" className="btn btn-primary" disabled={busy || !values.title.trim()}>Create project</button> :
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setManual(true)}>Enter details manually</button>}
        </div>
      </form>
    </div>
  );
}

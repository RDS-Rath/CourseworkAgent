import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Source } from "./context";

interface Runtime { path: string; version: string }
interface Failure { kind: string; message: string; details: string }
interface Report {
  runtimeVersion: string;
  filename: string;
  durationMs: number;
  parsed: boolean;
  rows: number;
  columns: number;
  columnNames: string[];
  emptyCells: { column: number; name: string; count: number }[];
  blankLines: number;
  issueCount: number;
  issues: { record: number; line: number; message: string }[];
}

type Outcome = { report: Report } | { filename: string; failure: Failure };

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function toFailure(error: unknown): Failure {
  if (typeof error === "object" && error && "message" in error) return error as Failure;
  return { kind: "exit", message: String(error), details: "" };
}

export default function DatasetCheck({ sources }: { sources: Source[] }) {
  const tables = sources.filter((source) => /\.(csv|tsv)$/i.test(source.filename));
  const [runtime, setRuntime] = useState<Runtime | null>(null);
  const [unavailable, setUnavailable] = useState<Failure | null>(null);
  const [opened, setOpened] = useState(false);
  const [selected, setSelected] = useState("");
  const [approving, setApproving] = useState(false);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const mounted = useRef(true);
  const source = tables.find((item) => String(item.id) === selected);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function discover() {
    setUnavailable(null);
    try {
      const found = await invoke<Runtime>("audit_runtime");
      if (mounted.current) setRuntime(found);
    } catch (error) {
      if (mounted.current) setUnavailable(toFailure(error));
    }
  }

  async function run() {
    if (!source || running) return;
    const { filename, content } = source;
    setApproving(false);
    setOutcome(null);
    setRunning(true);
    try {
      const report = await invoke<Report>("run_table_audit", { filename, content });
      if (mounted.current) setOutcome({ report });
    } catch (error) {
      if (mounted.current) setOutcome({ filename, failure: toFailure(error) });
    } finally {
      if (mounted.current) setRunning(false);
    }
  }

  if (!tables.length) return null;

  return (
    <details className="guided-run local-audit" data-testid="local-tools" onToggle={(event) => {
      if (event.currentTarget.open && !opened) { setOpened(true); void discover(); }
    }}>
      <summary>Local tools · Table audit</summary>
      <p role="status" data-testid="audit-runtime">
        {runtime ? `Windows PowerShell ${runtime.version} is installed.`
          : unavailable ? `Runner unavailable. ${unavailable.message} ${unavailable.details}`
          : "Looking for Windows PowerShell…"}
      </p>
      {unavailable && <button type="button" className="btn btn-secondary btn-small" onClick={() => void discover()}>Check again</button>}
      <label>Dataset <select data-testid="audit-dataset" value={source ? selected : ""} disabled={running}
        onChange={(event) => { setSelected(event.target.value); setApproving(false); setOutcome(null); }}>
        <option value="">Choose a CSV or TSV</option>
        {tables.map((item) => <option key={item.id} value={item.id}>{item.filename}</option>)}
      </select></label>

      {!approving && <button type="button" className="btn btn-secondary btn-small" data-testid="audit-review"
        disabled={!source || !runtime || running} onClick={() => setApproving(true)}>Run table audit…</button>}
      {approving && source && runtime && (
        <div className="guided-decision" role="group" aria-label="Approve local audit" data-testid="audit-approval">
          <span>Run the app's built-in data-quality script on <strong>{source.filename}</strong> with Windows PowerShell {runtime.version}?</span>
          <span className="audit-path">{runtime.path}</span>
          <span>The file's text is passed to it as data on this computer. The script makes no network requests, changes no files and stops after 45 seconds.</span>
          <div className="guided-actions">
            <button type="button" className="btn btn-primary btn-small" data-testid="audit-approve" onClick={() => void run()}>Approve and run</button>
            <button type="button" className="btn btn-secondary btn-small" data-testid="audit-cancel" onClick={() => setApproving(false)}>Cancel</button>
          </div>
        </div>
      )}
      {running && <p role="status" data-testid="audit-running">Running the audit…</p>}

      {outcome && "failure" in outcome && (
        <div role="alert" data-testid="audit-result" data-status="error">
          <p><strong>Audit did not run to completion for {outcome.filename}.</strong> {outcome.failure.message}</p>
          {outcome.failure.details && <pre>{outcome.failure.details}</pre>}
        </div>
      )}
      {outcome && "report" in outcome && <AuditReport report={outcome.report} />}
    </details>
  );
}

function AuditReport({ report }: { report: Report }) {
  const passed = report.parsed && report.issueCount === 0;
  return (
    <div role="status" data-testid="audit-result" data-status={passed ? "passed" : "failed"}>
      <p><strong>{passed ? "Passed" : "Failed"}: {report.filename}</strong>. {passed
        ? "Every record matches the header."
        : `${count(report.issueCount, "problem")} found.`}</p>
      <p data-testid="audit-counts">
        {count(report.rows, "data row")}{report.parsed ? "" : " read before checking stopped"}, {count(report.columns, "column")}
        {report.blankLines > 0 && `, ${count(report.blankLines, "blank line")} ignored`}.
        {" "}Windows PowerShell {report.runtimeVersion}, {(report.durationMs / 1000).toFixed(1)} s.
      </p>
      {report.issues.length > 0 && (
        <ul data-testid="audit-issues">
          {report.issues.map((issue, n) => (
            <li key={n}>{issue.record > 0 && `Record ${issue.record}, `}line {issue.line}: {issue.message}</li>
          ))}
        </ul>
      )}
      {report.issueCount > report.issues.length && <p>Showing the first {report.issues.length} of {report.issueCount} problems.</p>}
      {report.columnNames.length > 0 && (
        <p>Columns: {report.columnNames.map((name) => name.trim() || "(unnamed)").join(", ")}
          {report.columns > report.columnNames.length && ` and ${report.columns - report.columnNames.length} more`}</p>
      )}
      {report.emptyCells.length > 0 && (
        <p data-testid="audit-empty">Empty cells: {report.emptyCells.map((cell) => `${cell.name.trim() || `column ${cell.column}`} (${cell.count})`).join(", ")}</p>
      )}
    </div>
  );
}

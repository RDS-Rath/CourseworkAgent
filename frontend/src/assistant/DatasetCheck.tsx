import { useState } from "react";
import { auditTable } from "./auditTable";
import { visibleSourceText } from "../sources/SourceReader";
import type { Source } from "./context";

export default function DatasetCheck({ sources }: { sources: Source[] }) {
  const tables = sources.filter(s => /\.(csv|tsv)$/i.test(s.filename));
  const [id, select] = useState("");
  const [log, setLog] = useState("");
  const source = tables.find(s => String(s.id) === id);
  if (!tables.length) return null;
  function check() {
    if (!source) return;
    const messages = ["Running table audit on " + source.filename];
    try {
      const report = auditTable(visibleSourceText(source.filename, source.content), /\.tsv$/i.test(source.filename) ? "\t" : ",");
      messages.push(report.rows + " data rows, " + report.columns + " columns.");
      messages.push(report.failures.length ? "Failed. Wrong column count at records " + report.failures.slice(0, 20).join(", ") : "Passed. All records match the header width.");
    } catch (err) { messages.push("Failed. " + (err instanceof Error ? err.message : "Dataset could not be read.")); }
    setLog(messages.join("\n"));
  }
  return <details className="guided-run"><summary>Local tools</summary>
    <label>Dataset <select value={id} onChange={event => { select(event.target.value); setLog(""); }}>
      <option value="">Choose a CSV or TSV</option>
      {tables.map(s => <option key={s.id} value={s.id}>{s.filename}</option>)}
    </select></label>
    <button className="btn btn-secondary btn-small" disabled={!source} onClick={check}>Run table audit</button>
    {log && <pre role="status" style={{whiteSpace:"pre-wrap"}}>{log}</pre>}
  </details>;
}

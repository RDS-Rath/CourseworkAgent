import { useEffect, useRef, useState } from "react";
import { FileText, Search } from "lucide-react";
import type { Run } from "./schema";

export function passagesOf(run: Run) {
  const rows = run.trace.evidence
    .filter((e) => e.text)
    .sort((a, b) => a.line - b.line);
  if (rows.length) return rows;
  // Older downloads only contain quoted excerpts.
  const excerpts = new Map<string, string>();
  for (const d of run.deliverables)
    for (const line of d.markdown
      ?.split("## Source references")
      .at(1)
      ?.split("\n") ?? []) {
      const m = line.match(/^- \[(S\d+)\] brief line \d+: "(.*)"$/);
      if (m) excerpts.set(m[1], m[2]);
    }
  return run.trace.evidence
    .filter((e) => excerpts.has(e.label))
    .map((e) => ({ ...e, text: excerpts.get(e.label) }))
    .sort((a, b) => a.line - b.line);
}
export function DocumentReader({
  run,
  target,
  pulse,
}: {
  run: Run;
  target: string;
  pulse: number;
}) {
  const [search, setSearch] = useState("");
  const [highlight, setHighlight] = useState(target);
  const selected = useRef<HTMLDivElement>(null);
  const all = passagesOf(run);
  const term = search.trim().toLowerCase();
  const rows = all.filter(
    (e) =>
      !term || String(e.line) === term || e.text?.toLowerCase().includes(term),
  );
  useEffect(() => {
    if (!target) return;
    setSearch("");
    setHighlight(target);
    const frame = requestAnimationFrame(() => {
      selected.current?.focus({ preventScroll: true });
      selected.current?.scrollIntoView({
        block: "center",
        behavior: "instant",
      });
    });
    const timer = setTimeout(() => setHighlight(""), 3000);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [target, pulse]);
  return (
    <div className="rs-stack sources">
      <h1>Sources</h1>
      <section>
        <h2>
          <FileText size={20} />{" "}
          {run.trace.sourceName || "Coursework instructions"}
        </h2>
        <p>
          {run.trace.sourceName
            ? "These are the instructions from the file you supplied. Line numbers refer to the original file."
            : "Only saved excerpts are available. The original filename was not included in this review."}
        </p>
        <p className="rs-fine">
          {run.trace.coverage?.mode === "partial" ? "Partial coverage · " : ""}
          {all.length} passages available
        </p>
        {target && !all.some((e) => e.label === target) && (
          <p role="alert">That passage was not saved in this report.</p>
        )}
        <label className="source-find">
          <Search size={18} />
          <input
            type="search"
            value={search}
            aria-label="Search text or line number"
            placeholder="Search text or line number"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {rows.length === 0 && <p>No passages found.</p>}
        {rows.map((e) => (
          <div
            key={e.label}
            className={
              "passage" + (highlight === e.label ? " highlighted" : "")
            }
            ref={target === e.label ? selected : null}
            tabIndex={-1}
          >
            <small>Line {e.line}</small>
            <span>{e.text}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

import { ChevronRight, FileText } from "lucide-react";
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

export function originalGuideHref() {
  if (typeof document === "undefined") return null;
  return (
    document.querySelector<HTMLMetaElement>('meta[name="original-guide"]')
      ?.content || null
  );
}

function guideWindowName(run: Run, href: string) {
  const key = run.trace.sourceSha256 || href;
  const safe = key.replace(/[^A-Za-z0-9_-]/g, "-").slice(-48) || "original";
  return "coursework-guide-" + safe;
}

export function openOriginalGuide(run: Run, line = 0) {
  const href = originalGuideHref();
  if (!href || typeof window === "undefined") return false;
  const url = new URL(href, window.location.href);
  const unique =
    Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  if (line > 0) {
    url.hash = `line-${Math.floor(line)}?r=${unique}`;
  } else {
    url.hash = `top?r=${unique}`;
  }
  const opened = window.open(url.toString(), guideWindowName(run, href));
  opened?.focus();
  return true;
}

export function DocumentReader({ run }: { run: Run }) {
  const all = passagesOf(run);
  const available = Boolean(originalGuideHref());
  const name = run.trace.sourceName || "Coursework instructions";
  return (
    <div className="rs-stack sources">
      <h1>Sources</h1>
      <section>
        <h2>
          <FileText size={20} /> Files
        </h2>
        <p>
          Open the verified original instructions in a separate formatted tab.
          Citation line targets are highlighted there without changing this
          review tab.
        </p>
        <button
          type="button"
          className="guide-task"
          onClick={() => openOriginalGuide(run)}
        >
          <FileText size={22} aria-hidden="true" />
          <strong>
            {name}
            <small>
              {run.trace.coverage?.mode === "partial"
                ? "Partial coverage was recorded for this file."
                : "Original coursework instructions."}
            </small>
          </strong>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        {available ? (
          <p className="rs-fine">
            The original opens in a reusable guide tab and stays separate from
            this review.
          </p>
        ) : (
          <>
            <p className="rs-note" role="note">
              The original file is unavailable in this offline or exported
              report. Only the excerpts saved with the review can be shown.
            </p>
            {all.length > 0 ? (
              <details>
                <summary>Saved excerpts ({all.length})</summary>
                {all.map((e) => (
                  <div key={e.label} className="passage">
                    <small>Line {e.line}</small>
                    <span>{e.text}</span>
                  </div>
                ))}
              </details>
            ) : (
              <p className="rs-fine">No saved excerpts are available.</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

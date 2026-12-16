import { useMemo } from "react";
import { sourceLines } from "../sources/SourceReader";
import type { Source } from "./context";

const categories = [
  ["Topic choice", /\b(?:choose|select|pick|propose)\b.{0,45}\b(?:topic|subject|research question|theme)\b|\btopic of your choice\b/i],
  ["Marking criteria", /\b(?:marks?|weighting|graded on|assessed on|criteria)\b|\d\s*%/i],
  ["Deadline", /\b(?:due|deadline|submit by)\b/i],
  ["Deliverables", /\b(?:submit|deliverable|produce|implement|build|design|write|create|present|submission)\b/i],
  ["Constraints", /\b(?:must|maximum|minimum|words|minutes|individual|group|format|required)\b/i],
] as const;

export default function BriefReview({ sources, onSource, onDraft }: {
  sources: Source[];
  onSource: (id: number, query: string) => void;
  onDraft: (value: string) => void;
}) {
  const findings = useMemo(() => sources.flatMap(source => {
    const lines = sourceLines(source.filename, source.content).split(/\n|(?<=[.!?])\s+(?=[A-Z])/);
    return lines.flatMap(raw => {
      const quote = raw.trim().replace(/\s+/g, " ").slice(0, 400);
      const category = categories.find(([, pattern]) => pattern.test(quote));
      return category ? [{ source, quote, category: category[0] }] : [];
    });
  }), [sources]);
  const open = findings.some(f => f.category === "Topic choice");
  const prompt = open
    ? "Read the brief and rubric. Suggest three feasible topic options that fit the stated requirements. Explain each in one sentence and ask me to pick one or give my own."
    : "Read the brief and rubric. Draft a short numbered work plan for the specified assignment. Connect steps to deliverables and marking criteria. Identify any unresolved requirements and ask me to approve or revise the plan.";
  return <section className="brief-review" aria-label="Brief review">
    <details open>
      <summary>Brief review</summary>
      <p>{sources.length} source{sources.length === 1 ? "" : "s"} checked for instruction phrases.</p>
      {findings.length === 0 && <p>Open the sources to check for requirements or ask the assistant to read the brief.</p>}
      {categories.map(([name]) => {
        const matches = findings.filter(f => f.category === name);
        return matches.length > 0 && <details key={name}><summary>{name} ({matches.length})</summary>
          {matches.slice(0, 20).map((f, i) => <button key={i} type="button" className="brief-evidence"
            onClick={() => onSource(f.source.id, f.quote)}>{f.quote}<small>{f.source.filename}</small></button>)}
          {matches.length > 20 && <small>Showing the first 20 matches.</small>}
        </details>;
      })}
      <button className="btn btn-secondary" type="button" onClick={() => onDraft(prompt)}>
        {open ? "Explore topic options" : "Draft a work plan"}
      </button>
    </details>
  </section>;
}

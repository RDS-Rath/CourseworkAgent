import { useMemo, useState } from "react";
import type { Source } from "./context";
import { analyseBrief, categories, topicPrompt, planPrompt } from "./briefAnalysis";

interface Props {
  sources: Source[];
  onSource: (id: number, quote: string) => void;
  onRequest: (text: string) => void;
  disabled: boolean;
}

export default function BriefReview({ sources, onSource, onRequest, disabled }: Props) {
  const { findings, flags, open } = useMemo(() => analyseBrief(sources), [sources]);
  const [expanded, setExpanded] = useState<string[]>([]);
  return <section className="brief-review" aria-label="Brief review">
    <details open><summary>Brief review</summary>
      {categories.map(name => {
        const items = findings.filter(f => f.category === name);
        return items.length > 0 && <details key={name}><summary>{name} ({items.length})</summary>
          {(expanded.includes(name) ? items : items.slice(0, 8)).map((f,i) =>
            <button key={i} type="button" className="brief-evidence" onClick={() => onSource(f.source.id, f.quote)}>
              {f.quote}<small>{f.source.filename}</small>
            </button>)}
          {items.length > 8 && !expanded.includes(name) && <button type="button" onClick={() => setExpanded([...expanded,name])}>Show all</button>}
        </details>;
      })}
      {flags.length > 0 && <details><summary>Needs checking ({flags.length})</summary><ul>{flags.map(flag => <li key={flag}>{flag}</li>)}</ul></details>}
      <button className="btn btn-secondary" disabled={disabled} type="button" onClick={() => onRequest(open ? topicPrompt : planPrompt)}>
        {open ? "Explore topic options" : "Draft a work plan"}
      </button>
    </details>
  </section>;
}

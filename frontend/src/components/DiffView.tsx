import { diffLines } from "../deliverable";

const CONTEXT = 3;

/** Line changes with long unchanged stretches folded. */
export default function DiffView({ before, after, testId }: { before: string; after: string; testId: string }) {
  const lines = diffLines(before, after);
  const near = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.kind === "same") return;
    near.fill(true, Math.max(0, index - CONTEXT), Math.min(lines.length, index + CONTEXT + 1));
  });
  if (!near.includes(true)) return <p data-testid={testId}>No changes.</p>;
  const rows = [];
  for (let index = 0; index < lines.length; index += 1) {
    const { kind, text } = lines[index];
    if (near[index]) {
      rows.push(<span key={index} className={`diff-${kind}`}>{kind === "add" ? "+ " : kind === "remove" ? "- " : "  "}{text}{"\n"}</span>);
    } else {
      let end = index;
      while (end < lines.length && !near[end]) end += 1;
      rows.push(<span key={index} className="diff-skip">{`  … ${end - index} unchanged line${end - index === 1 ? "" : "s"}\n`}</span>);
      index = end - 1;
    }
  }
  return <pre className="file-view" data-testid={testId}>{rows}</pre>;
}

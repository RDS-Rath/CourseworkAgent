import type { Run } from "./schema";

export type Reply = {
  id: string;
  prompt: string;
  section: string;
  document?: string;
};
export type Answers = Record<string, string>;
const marker = /\[TO BE COMPLETED BY STUDENT:\s*([^\]]+)\]/gi;
const references =
  /\n## Source references\s*\n[\s\S]*?\nBrief fingerprint \(SHA-256\): [a-f0-9]{64}\s*$/i;
export function plain(text: string) {
  return text
    .replace(marker, (_, s: string) => s.trim())
    .replace(/ *\[S\d+(?:\s*,\s*S\d+)*\]/g, "")
    .replace(/\b(?:S|C|D)\d+(?=\s*[,;:])/g, "")
    .trim();
}
function body(s: string) {
  return s.replace(/\r\n?/g, "\n").replace(references, "").trim();
}
export function questions(run: Run): Reply[] {
  const out: Reply[] = [];
  for (const v of run.assessment?.verdicts ?? [])
    if (v.verdict !== "Met") {
      out.push({
        id: "criterion-" + v.id,
        section: v.criterion,
        prompt:
          plain(v.comment) ||
          "What evidence can you provide for this requirement?",
      });
    }
  for (const d of run.deliverables) {
    let section = d.title,
      n = 0;
    for (const line of body(d.markdown ?? "").split("\n")) {
      if (/^#+ /.test(line)) section = line.replace(/^#+ /, "");
      for (const m of line.matchAll(marker))
        out.push({
          id: d.id + "-" + n++,
          document: d.id,
          section: d.title + " · " + section,
          prompt: plain(m[1]),
        });
    }
  }
  return out;
}
export function drafts(run: Run, answers: Answers) {
  return run.deliverables.map((d) => {
    let n = 0,
      missing = 0;
    if (d.markdown === null) return { ...d, missing };
    const markdown = body(d.markdown)
      .replace(/ *\[S\d+(?:\s*,\s*S\d+)*\]/g, "")
      .replace(marker, () => {
        const answer = answers[d.id + "-" + n++]?.trim();
        if (!answer) missing++;
        return answer || "";
      })
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return {
      ...d,
      markdown,
      words: markdown.match(/\S+/g)?.length ?? 0,
      missing,
    };
  });
}
export function restore(text: string, run: Run, items: Reply[]): Answers {
  const x = JSON.parse(text);
  if (
    !run.trace.runId ||
    x.runId !== run.trace.runId ||
    x.version !== 1 ||
    !Array.isArray(x.responses)
  )
    throw Error("Wrong review");
  const answers: Answers = {};
  const allowed = new Map(items.map((q) => [q.id, q]));
  for (const r of x.responses) {
    if (
      !allowed.has(r.id) ||
      allowed.get(r.id)?.prompt !== r.prompt ||
      typeof r.answer !== "string" ||
      r.answer.length > 6000
    )
      throw Error("Invalid reply");
    answers[r.id] = r.answer;
  }
  return answers;
}

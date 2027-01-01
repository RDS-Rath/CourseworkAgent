// Deterministic scoring of explicit points-based checklists. No model, React or Tauri code.
//
// Rubric template. Each criterion has a heading with its weight, then one line per check:
//
//   Spatial layout (40 points)
//   20 points: The drawing shows a rectangle measuring 240 mm by 160 mm.
//   20 points: The drawing labels Workshop, Storage and Services.
//
// Supported checks:
//   The drawing shows a rectangle measuring <n> mm by <n> mm.
//   The drawing shows a line measuring <n> mm.
//   The drawing labels <label>, <label> and <label>.
//   The rationale mentions <one phrase>.
//   The rationale contains <n> words.          (exactly n, headings not counted)
//   The rationale contains at least <n> words.
//
// A total is given only when every check is supported and distinct, the checks of each criterion
// add up to its weight and the weights add up to 100. Otherwise earned is null.
//
// Files. "The drawing" is the one selected .svg file and "the rationale" is the one selected file
// with "rationale" in its name. A file that was not submitted earns nothing.
//
// SVG passage contract with the file reader. Dimensions are measured sizes in millimetres:
//   location "SVG geometry..."  one element per line: "Rectangle: 240 mm x 160 mm" or "Line: 20 mm"
//   location "SVG labels..."    one text label per line
// A line such as "[Transformed shapes not measured]" means absence cannot be concluded.
import type { ReviewFile } from "./types";

interface Evidence { filename: string; location: string; quote: string }
interface Check { description: string; earned: number | null; possible: number; evidence: Evidence[]; reason: string }
interface Criterion { name: string; earned: number | null; possible: number; checks: Check[] }
interface Result { criteria: Criterion[]; earned: number | null; possible: number; explanation: string }

type Rule =
  | { kind: "rectangle"; sides: [number, number] }
  | { kind: "line"; length: number }
  | { kind: "labels"; labels: string[] }
  | { kind: "mention"; phrase: string }
  | { kind: "words"; count: number; atLeast: boolean };

interface Outcome { met: boolean | null; evidence: Evidence[]; reason: string }
interface Line { filename: string; location: string; text: string; original?: string }

/* ---------- Rubric ---------- */

interface Section { name: string; possible: number; checks: { description: string; possible: number }[] }

const UNIT = "(?:points?|pts|marks?)";
const HEADING = new RegExp(`^(.+?)\\s*\\(\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}\\s*\\)\\s*:?$`, "i");
const CHECK = new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*${UNIT}\\s*:\\s*(.+)$`, "i");
/** Wording that changes a score, so it cannot be skipped as ordinary prose. */
const SCORING = new RegExp(`\\b(?:\\d+(?:\\.\\d+)?\\s*${UNIT}|bonus|deduct\\w*|penalt\\w*)\\b`, "i");

function readRubric(rubric: string): { sections: Section[]; unread: string[] } {
  const sections: Section[] = [];
  const unread: string[] = [];
  let open: Section | null = null;
  for (const raw of rubric.split(/\r?\n/)) {
    const marked = /^\s*(?:#{1,6}\s+|Section:\s+)/.test(raw);
    const line = raw.replace(/\*\*|__/g, "").replace(/^\s*(?:#{1,6}\s+|Section:\s+|[-*•]\s+|\d{1,2}[.)]\s+)?/, "").trim();
    if (!line || /^total\b/i.test(line)) continue;
    const check = line.match(CHECK);
    const heading = check ? null : line.match(HEADING);
    if (check) {
      if (open) open.checks.push({ possible: Number(check[1]), description: check[2].trim() });
      else unread.push(line);
    } else if (heading) {
      open = { name: heading[1].trim(), possible: Number(heading[2]), checks: [] };
      sections.push(open);
    } else {
      if (SCORING.test(line)) unread.push(line);
      if (marked) open = null;
    }
  }
  return { sections, unread };
}

function readRule(description: string): Rule | null {
  const text = description.replace(/\s+/g, " ").replace(/\.$/, "").trim();
  let match = text.match(/^the drawing shows a rectangle measuring (\d+(?:\.\d+)?) ?mm by (\d+(?:\.\d+)?) ?mm$/i);
  if (match) return { kind: "rectangle", sides: [Number(match[1]), Number(match[2])] };
  match = text.match(/^the drawing shows a line measuring (\d+(?:\.\d+)?) ?mm$/i);
  if (match) return { kind: "line", length: Number(match[1]) };
  match = text.match(/^the drawing labels (.+)$/i);
  if (match) {
    const labels = match[1].split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*/i);
    const clear = labels.every(label => label && !/\bor\b|[.;:]/i.test(label))
      && new Set(labels.map(fold)).size === labels.length;
    return clear ? { kind: "labels", labels } : null;
  }
  match = text.match(/^the rationale mentions (.+)$/i);
  if (match) return /\b(?:and|or|not)\b|[,;:.&]/i.test(match[1]) ? null : { kind: "mention", phrase: match[1] };
  match = text.match(/^the rationale contains (at least )?(\d+) words$/i);
  if (match) return { kind: "words", count: Number(match[2]), atLeast: !!match[1] };
  return null;
}

/** What a rule gives credit for. Two checks sharing a key would count the same work twice. */
function creditKeys(rule: Rule): string[] {
  switch (rule.kind) {
    case "rectangle": return ["rectangle " + [...rule.sides].sort((a, b) => a - b).join(" ")];
    case "line": return ["line " + rule.length];
    case "labels": return rule.labels.map(label => "label " + fold(label));
    case "mention": return ["mention " + fold(rule.phrase)];
    case "words": return ["words"];
  }
}

/* ---------- Files ---------- */

function fold(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Finds a whole word or phrase, ignoring case and spacing, and returns the original wording. */
function findPhrase(phrase: string, text: string): string | null {
  const words = phrase.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.match(new RegExp(`(?<![\\p{L}\\p{N}])${words.join("\\s+")}(?![\\p{L}\\p{N}])`, "iu"))?.[0] ?? null;
}

/** True when the bytes are UTF-8 text with an <svg> root element. */
function isSvg(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  const root = text.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>/gi, "").trim();
  return /^<svg(?=[\s/>])/.test(root) && /(?:<\/svg\s*>|^<svg\b[^<]*\/>)$/.test(root);
}

const linesOf = (file: ReviewFile, passages: ReviewFile["passages"]): Line[] =>
  passages.flatMap(passage => passage.text.split("\n").map(text => ({ filename: file.name, location: passage.location, text: text.trim() })))
    .filter(line => line.text);

const isMarker = (line: Line) => /^\[.*\]$/.test(line.text);
const incomplete = (lines: Line[]) => lines.some(line => isMarker(line) && /\bnot\b/i.test(line.text));
const quote = ({ filename, location, text, original }: Line, words = original ?? text): Evidence => ({ filename, location, quote: words });

const unmet = (reason: string): Outcome => ({ met: false, evidence: [], reason });
const unknown = (reason: string): Outcome => ({ met: null, evidence: [], reason });

function checkDrawing(rule: Extract<Rule, { kind: "rectangle" | "line" | "labels" }>, files: ReviewFile[]): Outcome {
  const drawings = files.filter(file => /\.svg$/i.test(file.name));
  if (!drawings.length) return unmet("No SVG drawing file was submitted.");
  if (drawings.length > 1) return unknown("More than one SVG file was submitted, so the drawing is ambiguous.");
  const [file] = drawings;
  if (!isSvg(file.bytes)) return unknown(`${file.name} could not be verified as an SVG file.`);

  const prefix = rule.kind === "labels" ? "SVG labels" : "SVG geometry";
  const passages = file.passages.filter(passage => passage.location.startsWith(prefix));
  const all = linesOf(file, passages);
  const inspected = file.passages.some(p => p.location === "Drawing page");
  if (inspected) {
    for (const p of file.passages) {
      let text: string | undefined;
      if (p.text.startsWith("Unverified") || (p.location === "Drawing page" && p.text.includes("Not inspected:"))) {
        text = "[Some drawing elements not verified]";
      } else if (rule.kind === "labels" && p.location.startsWith("Drawing label:")) {
        const literal = p.text.match(/^Label text \(written by the author, not a measurement\): ("(?:[^"\\]|\\.)*")\./);
        if (literal) text = JSON.parse(literal[1]) as string;
      } else if (p.location.startsWith("Drawing geometry:") && /^Geometry\. (Rectangle|Line): /.test(p.text)) {
        const mm = [...p.text.matchAll(/\(([\d.]+) mm on the page\)/g)].map(match => match[1]);
        if (mm.length === 2 && p.text.startsWith("Geometry. Rectangle:")) text = "Rectangle: " + mm[0] + " mm x " + mm[1] + " mm";
        if (mm.length === 1 && p.text.startsWith("Geometry. Line:")) text = "Line: " + mm[0] + " mm";
      }
      if (text) all.push({filename:file.name,location:p.location,text,original:p.text});
    }
  }
  if (!passages.length && !inspected) return unknown(file.name + " has no inspected drawing passages.");
  const lines = all.filter(line => !isMarker(line));
  const absent = (reason: string, found: Evidence[] = []): Outcome =>
    ({ met: incomplete(all) ? null : false, evidence: found, reason: incomplete(all) ? reason + " Parts of the drawing were not read." : reason });

  if (rule.kind === "labels") {
    const found: Evidence[] = [];
    const missing: string[] = [];
    for (const label of rule.labels) {
      const line = lines.find(item => findPhrase(label, item.text));
      if (line) found.push(quote(line));
      else missing.push(label);
    }
    return missing.length ? absent(`Labels not found: ${missing.join(", ")}.`, found)
      : { met: true, evidence: found, reason: "Every label was found in the drawing." };
  }

  const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
  const match = lines.find(line => {
    if (rule.kind === "line") {
      const size = line.text.match(/^line:? (\d+(?:\.\d+)?) ?mm\b/i);
      return !!size && same(Number(size[1]), rule.length);
    }
    const size = line.text.match(/^rect(?:angle)?:? (\d+(?:\.\d+)?) ?mm ?(?:x|×|by) ?(\d+(?:\.\d+)?) ?mm\b/i);
    if (!size) return false;
    const [a, b] = [Number(size[1]), Number(size[2])];
    const [c, d] = rule.sides;
    return (same(a, c) && same(b, d)) || (same(a, d) && same(b, c));
  });
  return match ? { met: true, evidence: [quote(match)], reason: "The measured geometry matches." }
    : absent(`No ${rule.kind} of that size was measured.`);
}

function checkRationale(rule: Extract<Rule, { kind: "mention" | "words" }>, files: ReviewFile[]): Outcome {
  const named = files.filter(file => /rationale/i.test(file.name) && !/\.svg$/i.test(file.name));
  if (!named.length) return unmet("No rationale file was submitted.");
  if (named.length > 1) return unknown("More than one rationale file was submitted, so the rationale is ambiguous.");
  const [file] = named;
  const all = linesOf(file, file.passages);
  const lines = all.filter(line => !isMarker(line));
  if (!lines.length) return unknown(`${file.name} has no readable text.`);

  if (rule.kind === "mention") {
    // Searched by passage, so that a phrase wrapped over two lines is still found.
    for (const passage of file.passages) {
      const words = findPhrase(rule.phrase, passage.text);
      if (words) return { met: true, evidence: [{ filename: file.name, location: passage.location, quote: words }], reason: "The phrase appears in the rationale." };
    }
    return incomplete(all) ? unknown("The phrase was not found, but parts of the rationale were not read.")
      : unmet("The phrase does not appear in the rationale.");
  }

  // Word and Markdown headings are not part of the word count.
  const body = lines.filter(line => !/^(?:Section: |#{1,6}\s)/.test(line.text));
  const count = body.flatMap(line => line.text.split(/\s+/)).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  const met = rule.atLeast ? count >= rule.count : count === rule.count;
  const reason = `Counted ${count} words, excluding headings; the rule asks for ${rule.atLeast ? "at least " : ""}${rule.count}.`;
  // Unread content could only add words.
  if (incomplete(all) && !(met && rule.atLeast)) return unknown(reason + " Parts of the rationale were not read.");
  const first = body[0];
  return { met, evidence: first ? [quote(first, first.text.slice(0, 160))] : [], reason };
}

function evaluate(rule: Rule, files: ReviewFile[]): Outcome {
  return rule.kind === "mention" || rule.kind === "words" ? checkRationale(rule, files) : checkDrawing(rule, files);
}

/* ---------- Scoring ---------- */

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const equal = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const total = (values: (number | null)[]) => values.includes(null) ? null : sum(values as number[]);

/** Returns null when the rubric has no points-based checks. Criterion weights alone give no grade. */
export function gradeSubmission(rubric: string, files: ReviewFile[]): Result | null {
  const { sections, unread } = readRubric(rubric);
  if (!sections.some(section => section.checks.length)) return null;

  const uses = new Map<string, number>();
  const rules = sections.map(section => section.checks.map(check => readRule(check.description)));
  for (const rule of rules.flat()) {
    if (rule) for (const key of creditKeys(rule)) uses.set(key, (uses.get(key) ?? 0) + 1);
  }

  const problems = new Set<string>();
  if (unread.length) problems.add(`Scoring lines not understood: ${unread.join(" / ")}`);

  const criteria = sections.map((section, index): Criterion => {
    const checks = section.checks.map((item, position): Check => {
      const rule = rules[index][position];
      let outcome: Outcome;
      if (!rule) {
        outcome = unknown("This rule is not supported.");
        problems.add("Some rules are not supported.");
      } else if (creditKeys(rule).some(key => uses.get(key)! > 1)) {
        outcome = unknown("Another check gives credit for the same work.");
        problems.add("Some checks would count the same work twice.");
      } else {
        outcome = evaluate(rule, files);
        if (outcome.met === null) problems.add("Some checks could not be verified.");
      }
      const earned = outcome.met === null ? null : outcome.met ? item.possible : 0;
      return { description: item.description, possible: item.possible, earned, evidence: outcome.evidence, reason: outcome.reason };
    });

    const repeated = sections.filter(other => fold(other.name) === fold(section.name)).length > 1;
    const balanced = equal(sum(section.checks.map(check => check.possible)), section.possible);
    if (repeated) problems.add(`The criterion "${section.name}" appears more than once.`);
    if (!balanced) problems.add(`The checks for "${section.name}" do not add up to ${section.possible} points.`);
    const earned = repeated || !balanced ? null : total(checks.map(check => check.earned));
    return { name: section.name, possible: section.possible, earned, checks };
  });

  const possible = sum(criteria.map(criterion => criterion.possible));
  if (!equal(possible, 100)) problems.add(`The criterion weights add up to ${possible}, not 100.`);
  const earned = problems.size ? null : total(criteria.map(criterion => criterion.earned));
  const explanation = earned === null
    ? `No total is given. ${[...problems].join(" ")}`
    : "Scored from the listed checks only. This does not judge quality.";
  return { criteria, earned, possible, explanation };
}

export type Grade = NonNullable<ReturnType<typeof gradeSubmission>>;

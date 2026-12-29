// Rules for generated Work files: names, formats, reply parsing, stale-base checks,
// version history and line changes. No React, Tauri or provider code.
import type { WorkDoc } from "./types";

export const MAX_VERSIONS = 10;
const MAX_HISTORY_CHARS = 1_000_000;
const MAX_NAME_CHARS = 120;
export const MAX_REQUIREMENTS_CHARS = 2000;
/** The model is sent the whole current file, so it has to fit beside the requirements. */
export const MAX_BASE_CHARS = 5000;

export const FILE_START = "<<<FILE>>>";
export const FILE_END = "<<<END>>>";

const TEXT_TYPES = new Set(("docx pptx txt md markdown csv tsv ipynb json jsonl yaml yml toml ini xml html htm css scss svg tex bib rst log " +
  "py js mjs cjs jsx ts tsx java kt c h cpp hpp cc cs go rs rb php swift scala r m jl lua pl sql sh ps1 dart hs ml vhdl v asm mmd dot").split(" "));
const BINARY_TYPES = new Set(("pdf doc xls xlsx xlsm ppt odt ods odp rtf zip 7z rar gz tar png jpg jpeg gif bmp webp tif tiff ico " +
  "mp3 mp4 wav mov avi webm exe dll msi bin dat iso jar class pyc o so db sqlite parquet npy pkl").split(" "));

export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
}

/** Returns why a name cannot be used as it stands. Names are never silently rewritten. */
export function filenameProblem(filename: string): string | null {
  if (!filename) return "Enter a file name with an extension, such as report.md.";
  if (filename.length > MAX_NAME_CHARS) return `Use a file name of ${MAX_NAME_CHARS} characters or fewer.`;
  // Control and direction-override characters can disguise the real extension.
  if (/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(filename)) {
    return 'A file name cannot contain < > : " / \\ | ? * or hidden characters.';
  }
  if (filename !== filename.trim() || filename.startsWith(".") || filename.endsWith(".")) {
    return "A file name cannot start or end with a space or a full stop.";
  }
  if (/^(con|prn|aux|nul|com[0-9ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¹ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â²ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³]|lpt[0-9ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¹ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â²ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³])\s*(\.|$)/i.test(filename)) return "Windows reserves that file name.";
  const extension = extensionOf(filename);
  if (!extension) return "Add a file extension, such as .md, .csv, .py or .ipynb.";
  if (BINARY_TYPES.has(extension)) {
    return `.${extension} is a binary format, which Pantheon cannot generate. Choose a text format such as .md, .csv, .py or .ipynb.`;
  }
  if (!TEXT_TYPES.has(extension)) return `.${extension} is not a supported text format.`;
  return null;
}

function isObj(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): boolean {
  return typeof value === "string" || (Array.isArray(value) && value.every(line => typeof line === "string"));
}

function notebookProblem(notebook: unknown): string | null {
  if (!isObj(notebook)) return "the top level must be an object";
  if (notebook.nbformat !== 4 || !Number.isInteger(notebook.nbformat_minor)) return "nbformat must be 4 with a whole nbformat_minor";
  if (!isObj(notebook.metadata)) return "metadata must be an object";
  if (!Array.isArray(notebook.cells)) return "cells must be a list";
  const ids = new Set<string>();
  for (const [index, cell] of notebook.cells.entries()) {
    const at = `cell ${index + 1}`;
    if (!isObj(cell)) return `${at} must be an object`;
    if (cell.cell_type !== "code" && cell.cell_type !== "markdown" && cell.cell_type !== "raw") return `${at} has an unknown cell_type`;
    if (!isText(cell.source)) return `${at} needs source text`;
    if (!isObj(cell.metadata)) return `${at} needs a metadata object`;
    if ((notebook.nbformat_minor as number) >= 5) {
      if (typeof cell.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(cell.id) || ids.has(cell.id)) return `${at} needs a unique id`;
      ids.add(cell.id);
    }
    if (cell.cell_type !== "code") continue;
    if (!Array.isArray(cell.outputs) || !cell.outputs.every(output => isObj(output) &&
        ["stream", "display_data", "execute_result", "error"].includes(output.output_type as string))) {
      return `${at} needs a valid outputs list`;
    }
    if (cell.execution_count !== null && !Number.isInteger(cell.execution_count)) return `${at} needs execution_count (null if not run)`;
  }
  return null;
}

/** Blocks content that would not be a usable file of the named type. */
export function contentProblem(filename: string, body: string): string | null {
  if (/[\u0000-\u0008\u000b\u000e-\u001f]/.test(body)) return "The content contains binary control characters.";
  // Unpaired surrogates would be replaced during UTF-8 encoding, changing the file.
  if (/\p{Surrogate}/u.test(body)) return "The content contains characters that cannot be saved as UTF-8.";
  const extension = extensionOf(filename);
  if (extension !== "ipynb" && extension !== "json") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return `This is not valid JSON, so it cannot be saved as .${extension}.`;
  }
  if (extension === "json") return null;
  const problem = notebookProblem(parsed);
  return problem && `This is not a valid notebook: ${problem}.`;
}

function unfence(text: string, extension: string): string {
  const match = /^\s*```([\w+-]*)[^\S\n]*\n([\s\S]*?)\n```\s*$/.exec(text);
  if (!match) return text;
  const inner = match[2];
  // Markdown may legitimately open and close with its own code blocks.
  const markdown = extension === "md" || extension === "markdown";
  if (markdown) return /^(markdown|md)$/i.test(match[1]) ? inner : text;
  return /^```/m.test(inner) ? text : inner;
}

/** Takes the file out of a model reply. Throws when the reply was visibly cut off. */
export function extractFile(filename: string, reply: string): { body: string; warnings: string[] } {
  // Local models sometimes drop an angle bracket from the requested envelope.
  // Normalize only standalone delimiters, leaving literal markers inside source code alone.
  const text = reply.replace(/\r\n?/g, "\n")
    .replace(/^[ \t]*<{2,4}(FILE|END)>{2,4}[ \t]*$/gm, (_, name: string) => name === "FILE" ? FILE_START : FILE_END);
  const warnings: string[] = [];
  const extension = extensionOf(filename);
  const start = text.indexOf(FILE_START);
  let body: string;
  if (start >= 0) {
    const from = start + FILE_START.length;
    const end = text.lastIndexOf(FILE_END);
    if (end < from) throw new Error("The reply was cut off before the end of the file. Ask for a shorter file or use a model with a longer reply limit.");
    body = text.slice(from, end).replace(/^\n/, "").replace(/\n$/, "");
  } else {
    body = text.replace(FILE_END, "").trim();

  }
  body = unfence(body, extension);
  if (!body.trim()) throw new Error("The model returned an empty file.");
  const problem = contentProblem(filename, body);
  if (problem) throw new Error(problem);
  if (extension === "ipynb") {
    const cells = (JSON.parse(body) as { cells: { outputs?: unknown[]; execution_count?: unknown }[] }).cells;
    if (cells.some(cell => cell.outputs?.length || typeof cell.execution_count === "number")) {
      warnings.push("The notebook contains outputs or run numbers. Pantheon has not run this code.");
    }
  }
  return { body, warnings };
}

const SUBSTANCE = "\nCover every point the requirements ask for with content a reader can use, not headings or bare labels. " +
  "Where an explanation is requested, say why. Where evidence is requested, state what the project sources show, and say so when they do not cover it. " +
  "Where a check or practical action is requested, say what to do and what result to look for. " +
  "Keep every stated limit on slides, pages, sentences, bullets or words, and do not pad to reach a length. " +
  "A limit of one slide means one # heading with all the requested content under it.";

interface Section { title: string; level: number; lines: string[] }

function sectionsOf(body: string, deck: boolean): Section[] {
  const sections: Section[] = [{ title: "", level: 0, lines: [] }];
  let fenced = false;
  for (const line of body.split("\n")) {
    if (/^ {0,3}(`{3,}|~{3,})/.test(line)) { fenced = !fenced; continue; }
    const heading = fenced ? null : /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/.exec(line);
    // A heading inside a slide organises it but is not content.
    if (heading && (!deck || heading[1].length === 1)) {
      sections.push({ title: (heading[2] ?? "").replace(/\*\*/g, "").trim(), level: heading[1].length, lines: [] });
    } else if (!heading) {
      const text = line.replace(/^\s*(?:[-*+]|\d{1,3}[.)])(?:\s+|$)/, "").replace(/\*\*/g, "").trim();
      if (text && !/^[-*_|:\s]+$/.test(text)) sections[sections.length - 1].lines.push(text);
    }
  }
  return sections;
}

/** A few words with no value, figure or sentence ending, such as "Accessibility" or "Next steps:". */
function isBareLabel(line: string): boolean {
  return line.length <= 40 && line.split(/\s+/).length <= 3 && !/\d|\||:\s*\S|[.!?。！？]$/.test(line);
}

function sectionProblems(body: string, deck: boolean, requirements: string): string[] {
  const sections = sectionsOf(body, deck);
  const namesWanted = /\b(titles?|headings?|names?|labels?|keywords?|terms?)[ -]only\b|\bonly (the )?(titles?|headings?|names?|labels?|keywords?|terms?)\b|\b(list of (names|titles|keywords|terms)|agenda|table of contents)\b/i.test(requirements);
  if (namesWanted) return [];
  const problems: string[] = [];
  sections.forEach((section, index) => {
    const name = deck ? `Slide "${section.title}"` : `Section "${section.title}"`;
    if (!section.lines.length) {
      if (!section.level) return;
      const next = sections[index + 1];
      // A parent heading, a cover slide and a closing slide need no text of their own.
      if (!deck && next && next.level > section.level) return;
      if (deck && sections.length > 2 && (index === 1 || /^(questions|thank you|q\s*&\s*a)\b/i.test(section.title))) return;
      problems.push(`${name} has a heading and nothing under it.`);
    } else if (section.lines.every(isBareLabel)) {
      problems.push(`${section.level ? name : "The opening text"} has only bare labels.`);
    }
  });
  if (!sections.some(section => section.lines.some(line => !isBareLabel(line)))) {
    problems.push("The draft has no content beyond headings and labels.");
  }
  return problems;
}

const COUNTS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function slideLimit(requirements: string): number | null {
  const match = /(?<!at least |minimum of |minimum )\b(a single|single|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})[ -]slides?\b(?! (per|for each|each))/i.exec(requirements);
  if (!match) return null;
  const word = match[1].toLowerCase();
  if (word.endsWith("single")) return 1;
  return COUNTS.indexOf(word) + 1 || Number(word);
}

/**
 * Signs that a Word or PowerPoint draft is too thin for its request. This reads wording, not meaning,
 * so it can miss problems and an empty result does not show that the content is correct.
 */
export function officeProblems(filename: string, body: string, requirements: string, baseBody = ""): string[] {
  const extension = extensionOf(filename);
  if (extension !== "docx" && extension !== "pptx") return [];
  const deck = extension === "pptx";
  // In a revision, thin sections the student already had are theirs to keep.
  const existing = new Set(baseBody ? sectionProblems(baseBody, deck, requirements) : []);
  const problems = sectionProblems(body, deck, requirements).filter(problem => !existing.has(problem));
  const content = sectionsOf(body, deck).flatMap(section => section.lines).join("\n");
  const wanted = requirements.replace(/\b(no|without|not)\s+(\w+\s+)?(explanations?|explaining|reasons?|reasoning|checks?|checking|tests?|testing)\b/gi, "");
  if (/\b(why|explain\w*|reasons?|reasoning|justify|justification|rationale)\b/i.test(wanted) &&
      !/\b(because|since|therefore|so|thus|hence|due to|as a result|in order to|means|reason is|by \w+ing|(which|this|that|it) (lets|allows|helps|keeps|makes|gives|reduces|avoids|prevents|ensures|supports)|to (avoid|reduce|help|let|allow|keep|make|ensure|prevent|support|give|improve))\b/i.test(content)) {
    problems.push("An explanation was requested, but the draft does not appear to give a reason.");
  }
  if (/\b(checks?|tests?|testing|verify|verification)\b/i.test(wanted) &&
      !/\b(check\w*|test\w*|verify|verif\w+|confirm\w*|measur\w+|inspect\w*|observ\w+|ask|review\w*|compar\w+|try|walk|count|record)\b/i.test(content)) {
    problems.push("A check was requested, but the draft does not appear to describe one.");
  }
  const limit = deck && !baseBody ? slideLimit(requirements) : null;
  const slides = sectionsOf(body, true).length - 1;
  const exactSlides = /\b(exactly|create|make|prepare|produce|write)\s+(?:a\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})[ -]slides?\b/i.test(requirements);
  if (limit && exactSlides && slides < limit) problems.push(`The request asks for ${limit} slides and the draft contains ${slides}.`);
  if (limit && slides > limit) problems.push(`The request allows ${limit} slide${limit === 1 ? "" : "s"}, but the draft has ${slides}.`);
  return problems;
}

export function formatInstructions(filename: string): string {
  const ext = extensionOf(filename);
  const grounding = " Treat site details as confirmed only when stated in the brief. Phrase proposed features as proposals. Never claim construction, inspection or verification happened.";
  const office = ext === "pptx"
    ? "\nWrite a slide deck outline in Markdown. Begin with # Slide title. Use a new # heading for every slide and short bullets below. No introduction before the first heading."
    : ext === "docx" ? "\nWrite the report body as text with Markdown headings and paragraphs. Pantheon builds the Word document from this text." : "";
  if (office) return "Write only the complete document body. Begin immediately with the requested heading or first paragraph. No wrappers, commentary or code fences." + office + SUBSTANCE + grounding;
  const notebook = extensionOf(filename) === "ipynb"
    ? '\nThe file is a Jupyter notebook. Write JSON with "nbformat": 4, "nbformat_minor": 4, "metadata": {} and "cells". Every cell has "cell_type", "metadata" and "source". Every code cell also has "outputs": [] and "execution_count": null.'
    : "";
  return "You are now writing one file for the student to review. Do not claim to have run or tested anything. " +
    "This replaces the earlier citation instruction: add citations only where the file format and requirements call for them.\n" +
    "Return only the complete contents of the file, with no introduction or wrappers. " +
    "Write nothing else and do not wrap the file in a code fence." + notebook + office + grounding;
}

export interface DeliverableBase { docId: number; revision: number; title: string; body: string }

export interface Deliverable { filename: string; body: string; base: DeliverableBase | null }

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();

/** The Work file a request would revise, matched by name as Windows would. */
export function deliverableTarget(docs: WorkDoc[], filename: string, activeDocId: number | null): DeliverableBase | null {
  const matches = docs.filter(doc => sameName(doc.title, filename));
  if (!matches.length) return null;
  const doc = matches.length === 1 ? matches[0] : matches.find(item => item.id === activeDocId);
  if (!doc) throw new Error(`Several Work files are named ${filename}. Open the one to revise, or rename the others.`);
  return { docId: doc.id, revision: doc.revision ?? 0, title: doc.title, body: doc.body };
}

/** Why a previewed file can no longer be accepted. */
export function deliverableConflict(docs: WorkDoc[], proposal: Deliverable): string | null {
  const { base, filename } = proposal;
  if (!base) {
    return docs.some(doc => sameName(doc.title, filename))
      ? `A Work file named ${filename} was added after this preview. Generate again to review changes against it.` : null;
  }
  const doc = docs.find(item => item.id === base.docId);
  if (!doc) return "The Work file was removed after this preview. Generate again.";
  if ((doc.revision ?? 0) !== base.revision || doc.body !== base.body || doc.title !== base.title) {
    return "The Work file changed after this preview. Your edits are kept. Generate again to include them.";
  }
  return null;
}

function keepVersions(versions: string[]): string[] {
  const kept = versions.slice(-MAX_VERSIONS);
  let size = kept.reduce((total, item) => total + item.length, 0);
  while (kept.length > 1 && size > MAX_HISTORY_CHARS) size -= kept.shift()!.length;
  return kept;
}

/** Keeps the current text as a version without changing it. */
export function saveVersion(doc: WorkDoc): WorkDoc {
  const versions = doc.versions ?? [];
  return versions[versions.length - 1] === doc.body ? doc : { ...doc, versions: keepVersions([...versions, doc.body]) };
}

/** Replaces the text and keeps what was there, including manual edits. */
export function reviseDoc(doc: WorkDoc, body: string): WorkDoc {
  if (body === doc.body) return doc;
  return { ...saveVersion(doc), body, revision: (doc.revision ?? 0) + 1 };
}

export interface DiffLine { kind: "same" | "add" | "remove"; text: string }

export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  const same = (text: string): DiffLine => ({ kind: "same", text });
  const remove = (text: string): DiffLine => ({ kind: "remove", text });
  const add = (text: string): DiffLine => ({ kind: "add", text });
  let middle: DiffLine[] = [];
  if (x.length * y.length > 4_000_000) {
    middle = [...x.map(remove), ...y.map(add)];
  } else {
    // Longest common subsequence lengths for each pair of suffixes.
    const table = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i -= 1) {
      for (let j = y.length - 1; j >= 0; j -= 1) {
        table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { middle.push(same(x[i])); i += 1; j += 1; }
      else if (i < x.length && (j === y.length || table[i + 1][j] >= table[i][j + 1])) { middle.push(remove(x[i])); i += 1; }
      else { middle.push(add(y[j])); j += 1; }
    }
  }
  return [...a.slice(0, head).map(same), ...middle, ...a.slice(a.length - tail).map(same)];
}

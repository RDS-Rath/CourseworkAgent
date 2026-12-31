// Reads the actual files of a submission for review, on this device. The original bytes are kept
// for export, and anything that cannot be read is said so in the passages.

import { unzipSync } from "fflate";
import type { Unzipped } from "fflate";
import { officeBytes } from "../assistant/officeDeliverables";
import { contentProblem, extensionOf, filenameProblem } from "../deliverable";
import { extractWord } from "../sources/docx";
import type { ReviewFile } from "./types";
import { inspectSvg } from "./visual";

type Passage = ReviewFile["passages"][number];

const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;
const MAX_ENTRIES = 2000;
const MAX_TEXT_CHARS = 1_000_000;
const LINES_PER_PASSAGE = 40;

/** Inflates the wanted parts, after checking the whole directory so that nothing is inflated from a file over the limits. */
function unzip(bytes: Uint8Array, wanted: (name: string) => boolean): { files: Unzipped; names: string[] } {
  const names = new Set<string>();
  let expanded = 0;
  unzipSync(bytes, { filter(entry) {
    if (names.has(entry.name)) throw Error("The file repeats a part and cannot be read reliably.");
    names.add(entry.name);
    if (names.size > MAX_ENTRIES) throw RangeError(`The file has more than ${MAX_ENTRIES} parts.`);
    // A stored entry is copied at its compressed size, whatever size it declares.
    if (wanted(entry.name)) expanded += Math.max(entry.size, entry.originalSize);
    if (expanded > MAX_EXPANDED_BYTES) throw RangeError("The file is too large once expanded.");
    return false;
  }});
  return { files: unzipSync(bytes, { filter: entry => wanted(entry.name) }), names: [...names] };
}

function xml(files: Unzipped, path: string): Element {
  const bytes = files[path];
  if (!bytes) throw Error(`The file is missing ${path}.`);
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw Error(`${path} is not readable XML.`);
  return doc.documentElement;
}

function elements(root: Element, name: string): Element[] {
  return Array.from(root.getElementsByTagNameNS("*", name));
}

function attribute(el: Element, name: string): string | undefined {
  return Array.from(el.attributes).find(item => item.name === name)?.value;
}

// The relationship id is namespaced ("r:id"), unlike the numeric "id" beside it.
function relationId(el: Element): string | undefined {
  return Array.from(el.attributes).find(item => item.localName === "id" && item.name !== "id")?.value;
}

interface Relation { id: string; type: string; path: string }

function relations(files: Unzipped, part: string): Relation[] {
  const slash = part.lastIndexOf("/");
  const path = `${part.slice(0, slash)}/_rels/${part.slice(slash + 1)}.rels`;
  if (!files[path]) return [];
  return elements(xml(files, path), "Relationship")
    .filter(el => attribute(el, "TargetMode") !== "External")
    .map(el => ({
      id: attribute(el, "Id") ?? "",
      type: attribute(el, "Type") ?? "",
      path: new URL(attribute(el, "Target") ?? "", "file:///" + part).pathname.slice(1),
    }));
}

// ---- PowerPoint ----

function paragraphText(el: Element): string {
  if (el.localName === "pPr" || el.localName === "rPr") return "";
  if (el.localName === "t") return el.textContent ?? "";
  if (el.localName === "br") return "\n";
  if (el.localName === "tab") return " ";
  return Array.from(el.children).map(paragraphText).join("");
}

function shapeText(root: Element, skipped: string[]): { lines: string[]; unread: Set<string> } {
  const lines: string[] = [];
  const unread = new Set<string>();
  function visit(el: Element) {
    switch (el.localName) {
      case "AlternateContent": {
        // Choice and Fallback hold the same content twice.
        const children = Array.from(el.children);
        const branch = children.find(item => item.localName === "Choice") ?? children.find(item => item.localName === "Fallback");
        if (branch) Array.from(branch.children).forEach(visit);
        return;
      }
      case "p": {
        if (elements(el, "oMath").length) unread.add("[Equation layout not read]");
        const text = paragraphText(el).trim();
        if (text) lines.push(text);
        return;
      }
      case "sp": {
        const placeholder = elements(el, "ph")[0];
        if (placeholder && skipped.includes(attribute(placeholder, "type") ?? "")) return;
        if (!placeholder && !elements(el, "t").some(item => item.textContent?.trim())) unread.add("[Drawn shapes not interpreted]");
        break;
      }
      case "pic": unread.add("[Picture or media not read]"); return;
      case "blipFill": unread.add("[Picture or media not read]"); return;
      case "cxnSp": unread.add("[Connector lines not interpreted]"); return;
      case "graphicData": {
        const uri = attribute(el, "uri") ?? "";
        if (uri.endsWith("/table")) break;
        unread.add(uri.endsWith("/chart") || uri.endsWith("/chartex") ? "[Chart not read]"
          : uri.endsWith("/diagram") ? "[SmartArt diagram not read]" : "[Embedded object not read]");
        return;
      }
    }
    Array.from(el.children).forEach(visit);
  }
  visit(root);
  return { lines, unread };
}

function slidePassages(bytes: Uint8Array): Passage[] {
  const { files } = unzip(bytes, name => name.startsWith("ppt/") && /\.(xml|rels)$/.test(name));
  const main = "ppt/presentation.xml";
  const presentation = xml(files, main);
  const links = relations(files, main);
  const passages: Passage[] = [];
  elements(presentation, "sldId").forEach((entry, index) => {
    const location = `Slide ${index + 1}`;
    const id = relationId(entry);
    const path = links.find(link => link.id === id)?.path;
    if (!path || !files[path]) throw Error(`${location} is missing from the presentation.`);
    const slide = xml(files, path);
    const { lines, unread } = shapeText(slide, ["sldNum", "sldImg"]);
    if (!lines.length) lines.push("[No extractable text on this slide]");
    if (attribute(slide, "show") === "0") lines.unshift("[Hidden slide]");
    passages.push({ location, text: [...lines, ...unread].join("\n") });

    const notes = relations(files, path).find(link => link.type.endsWith("/notesSlide"));
    if (!notes) return;
    const said = shapeText(xml(files, notes.path), ["sldNum", "sldImg", "hdr", "ftr", "dt"]);
    if (said.lines.length || said.unread.size) {
      passages.push({ location: location + " notes", text: [...said.lines, ...said.unread].join("\n") });
    }
  });
  if (!passages.length) throw Error("The presentation has no slides.");
  return passages;
}

// ---- Word ----

function wordPassages(bytes: Uint8Array): Passage[] {
  const { files, names } = unzip(bytes, name => name === "word/document.xml" || name === "word/styles.xml");
  const passages: Passage[] = [];
  const seen = new Map<string, number>();
  let location = "Document";
  let lines: string[] = [];
  const flush = () => {
    if (!lines.length) return;
    const count = (seen.get(location) ?? 0) + 1;
    seen.set(location, count);
    passages.push({ location: count > 1 ? `${location} (${count})` : location, text: lines.join("\n") });
    lines = [];
  };
  const text = extractWord(files);
  for (const line of text ? text.split("\n") : []) {
    if (line.startsWith("Section: ")) {
      flush();
      location = line.slice("Section: ".length);
    }
    lines.push(line);
  }
  flush();
  if (!passages.length) passages.push({ location, text: "[No readable text. Images and embedded objects are not read.]" });

  const omitted = new Set<string>();
  for (const name of names) {
    const part = /^word\/(header|footer|footnotes|endnotes|comments)\d*\.xml$/.exec(name);
    if (part) omitted.add(part[1]);
  }
  if (omitted.size) passages.push({ location: "Not read", text: `[Word parts not read: ${[...omitted].sort().join(", ")}]` });
  return passages;
}

// ---- Text, code and notebooks ----

function decode(bytes: Uint8Array): string {
  let text = "";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error("The file is not valid UTF-8 text.");
  }
  if (text.includes("\u0000")) throw Error("The file is not valid UTF-8 text.");
  return text.replace(/\r\n?/g, "\n");
}

function linePassages(text: string): Passage[] {
  const lines = text.replace(/\n+$/, "").split("\n");
  const passages: Passage[] = [];
  for (let start = 0; start < lines.length; start += LINES_PER_PASSAGE) {
    const chunk = lines.slice(start, start + LINES_PER_PASSAGE);
    const body = chunk.join("\n");
    if (body.trim()) passages.push({ location: `Lines ${start + 1}-${start + chunk.length}`, text: body });
  }
  return passages;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

// Notebook text is a string or a list of lines.
function joined(value: unknown): string {
  if (typeof value === "string") return value;
  return Array.isArray(value) && value.every(item => typeof item === "string") ? value.join("") : "";
}

function outputText(output: unknown): string {
  const item = record(output);
  if (item.output_type === "stream") return joined(item.text);
  if (item.output_type === "error") return `${String(item.ename)}: ${String(item.evalue)}`;
  const data = record(item.data);
  const lines = [joined(data["text/plain"])];
  if (Object.keys(data).some(type => type.startsWith("image/"))) lines.push("[Image output not read]");
  else if (Object.keys(data).some(type => type !== "text/plain")) lines.push("[Rich output not read]");
  return lines.filter(Boolean).join("\n") || "[Output not read]";
}

function notebookPassages(text: string): Passage[] {
  let cells: unknown;
  try {
    cells = record(JSON.parse(text)).cells;
  } catch {
    throw Error("The notebook is not valid JSON.");
  }
  if (!Array.isArray(cells) || !cells.length) throw Error("The notebook has no readable cells.");
  return cells.map((value, index) => {
    const cell = record(value);
    const kind = cell.cell_type;
    if (kind !== "code" && kind !== "markdown" && kind !== "raw") throw Error(`Notebook cell ${index + 1} has an unknown type.`);
    const source = joined(cell.source);
    const lines = [source.trim() ? source : "[Empty cell]"];
    if (cell.attachments) lines.push("[Attachment not read]");
    if (Array.isArray(cell.outputs) && cell.outputs.length) lines.push("Output:", ...cell.outputs.map(outputText));
    return { location: `Cell ${index + 1} (${kind})`, text: lines.join("\n") };
  });
}

// ---- Entry points ----

// Every format Pantheon can write is readable here, and nothing else.
function supported(name: string): string {
  const extension = extensionOf(name);
  if (!extension || filenameProblem("file." + extension)) {
    throw Error(`${name} cannot be reviewed. Use PPTX, DOCX, an SVG drawing, a text or code file, or a Jupyter notebook.`);
  }
  return extension;
}

function read(name: string, bytes: Uint8Array): ReviewFile {
  const extension = supported(name);
  if (bytes.length > MAX_FILE_BYTES) throw RangeError(`${name} is larger than 32 MB.`);
  const passages = extension === "pptx" ? slidePassages(bytes)
    : extension === "docx" ? wordPassages(bytes)
    : extension === "ipynb" ? notebookPassages(decode(bytes))
    // Drawings are read as geometry and labels, not as source markup.
    : extension === "svg" ? inspectSvg(bytes)
    : linePassages(decode(bytes));
  if (!passages.length) throw Error(`${name} has no readable text.`);
  if (passages.reduce((total, passage) => total + passage.text.length, 0) > MAX_TEXT_CHARS) {
    throw RangeError(`${name} has too much text to review. Split it into smaller files.`);
  }
  return { name, bytes, passages };
}

export async function readReviewFile(file: File): Promise<ReviewFile> {
  // Checked before the file is loaded into memory.
  supported(file.name);
  if (file.size > MAX_FILE_BYTES) throw RangeError(`${file.name} is larger than 32 MB.`);
  return read(file.name, new Uint8Array(await file.arrayBuffer()));
}

/** A Work file as it would be exported, read back from those bytes. */
export async function workReviewFile(doc: { title: string; body: string }): Promise<ReviewFile> {
  const problem = filenameProblem(doc.title) ?? contentProblem(doc.title, doc.body);
  if (problem) throw Error(problem);
  const office = /\.(docx|pptx)$/i.test(doc.title);
  return read(doc.title, office ? officeBytes(doc.title, doc.body) : new TextEncoder().encode(doc.body));
}

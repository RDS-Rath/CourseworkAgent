import type { AppState } from "../state";

export const SOURCE_ACCEPT = ".html,.htm,.txt,.md,.pdf,.docx,.xlsx,.csv,.tsv";
export const MAX_SOURCE_BYTES = 1024 * 1024;
export const MAX_TOTAL_SOURCE_BYTES = 16 * 1024 * 1024;
export const MAX_FILENAME_CHARS = 255;

export interface SourceFile {
  filename: string;
  content: string;
}

export type SourceProblem =
  | "unsupported"
  | "too-large"
  | "unreadable"
  | "not-text"
  | "empty"
  | "duplicate"
  | "no-space"
  | "project-missing";

export interface SourceRejection {
  filename: string;
  problem: SourceProblem;
}

export interface SourcePlan {
  accepted: SourceFile[];
  renamed: { from: string; to: string }[];
  rejected: SourceRejection[];
}

export function isSupportedSourceName(name: string): boolean {
  return name.length >= 1 && name.length <= MAX_FILENAME_CHARS && /\.(html?|txt|md|pdf|docx|xlsx|csv|tsv)$/i.test(name);
}

export function storedBytes(content: string): number {
  return new TextEncoder().encode(JSON.stringify(content)).length;
}

function textBytes(content: string): number {
  return new TextEncoder().encode(content).length;
}

function splitName(filename: string): { base: string; extension: string } {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return { base: filename, extension: "" };
  return { base: filename.slice(0, dot), extension: filename.slice(dot) };
}

function freeName(filename: string, used: Set<string>): string {
  const { base, extension } = splitName(filename);
  for (let index = 2; ; index += 1) {
    const suffix = ` (${index})`;
    const room = MAX_FILENAME_CHARS - extension.length - suffix.length;
    const candidate = `${base.slice(0, room)}${suffix}${extension}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

export function planSources(state: AppState, projectId: number | null, files: SourceFile[]): SourcePlan {
  const plan: SourcePlan = { accepted: [], renamed: [], rejected: [] };
  const project = projectId === null ? { sources: [] } : state.projects.find((item) => item.id === projectId);
  if (!project) {
    for (const file of files) plan.rejected.push({ filename: file.filename, problem: "project-missing" });
    return plan;
  }

  const copies: { keys: string[]; content: string }[] = [];
  const used = new Set<string>();
  for (const source of project.sources) {
    const key = source.filename.toLowerCase();
    used.add(key);
    copies.push({ keys: [key], content: source.content });
  }

  let total = 0;
  for (const item of state.projects) {
    for (const source of item.sources) total += storedBytes(source.content);
  }
  for (const entry of state.trash) {
    if (entry.kind !== "project") continue;
    for (const source of entry.item.sources) total += storedBytes(source.content);
  }

  for (const file of files) {
    if (!isSupportedSourceName(file.filename)) {
      plan.rejected.push({ filename: file.filename, problem: "unsupported" });
      continue;
    }
    if (file.content.trim() === "") {
      plan.rejected.push({ filename: file.filename, problem: "empty" });
      continue;
    }
    if (textBytes(file.content) > MAX_SOURCE_BYTES) {
      plan.rejected.push({ filename: file.filename, problem: "too-large" });
      continue;
    }

    const originalKey = file.filename.toLowerCase();
    if (copies.some((copy) => copy.keys.includes(originalKey) && copy.content === file.content)) {
      plan.rejected.push({ filename: file.filename, problem: "duplicate" });
      continue;
    }

    let filename = file.filename;
    const renamed = used.has(originalKey);
    if (renamed) filename = freeName(file.filename, used);

    const size = storedBytes(file.content);
    if (total + size > MAX_TOTAL_SOURCE_BYTES) {
      plan.rejected.push({ filename: file.filename, problem: "no-space" });
      continue;
    }

    if (renamed) plan.renamed.push({ from: file.filename, to: filename });
    const key = filename.toLowerCase();
    used.add(key);
    copies.push({ keys: key === originalKey ? [key] : [originalKey, key], content: file.content });
    total += size;
    plan.accepted.push({ filename, content: file.content });
  }
  return plan;
}

export async function readSourceFile(file: File): Promise<SourceFile | SourceRejection> {
  if (!isSupportedSourceName(file.name)) return { filename: file.name, problem: "unsupported" };
  const document = /\.(pdf|docx|xlsx)$/i.test(file.name);
  if (file.size > (document ? 16 * MAX_SOURCE_BYTES : MAX_SOURCE_BYTES)) return { filename: file.name, problem: "too-large" };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { filename: file.name, problem: "unreadable" };
  }
  if (document) {
    try {
      const { extractDocument } = await import("./documents");
      const content = await extractDocument(file.name, bytes);
      if (!content.trim()) return { filename: file.name, problem: "empty" };
      if (textBytes(content) > MAX_SOURCE_BYTES) return { filename: file.name, problem: "too-large" };
      return { filename: file.name, content };
    } catch (err) { return { filename: file.name, problem: err instanceof RangeError ? "too-large" : "unreadable" }; }
  }
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { filename: file.name, problem: "not-text" };
  }
  if (content.includes("\u0000")) return { filename: file.name, problem: "not-text" };
  return { filename: file.name, content };
}

export function problemText(problem: SourceProblem): string {
  switch (problem) {
    case "unsupported":
      return "Choose PDF, DOCX, XLSX, CSV, TSV, HTML, text or Markdown.";
    case "too-large":
      return "Source exceeds the import limit (16 MB per document, 1 MB extracted text).";
    case "unreadable":
      return "The file could not be read.";
    case "not-text":
      return "Not valid UTF-8 text.";
    case "empty":
      return "No readable text or cell values found. Scanned PDFs need the Windows app and an installed OCR language.";
    case "duplicate":
      return "Already in this project.";
    case "no-space":
      return "Not added. The 16 MB limit for sources, including Trash, would be exceeded.";
    case "project-missing":
      return "The project is no longer available.";
  }
}

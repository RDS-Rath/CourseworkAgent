//! Packages the student's selected files, unchanged, with a separate Pantheon review manifest.
//! The student still submits the work themselves.

import { invoke, isTauri } from "@tauri-apps/api/core";
import { strToU8, zipSync } from "fflate";
import type { ReviewFile, ReviewResult } from "./types";

/** The manifest's path inside the ZIP. Selected files sit at the top level. */
export const MANIFEST_PATH = "pantheon-review/manifest.json";
export const MAX_FILES = 50;
export const MAX_FILE_BYTES = 16 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 48 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 1024 * 1024;

const MAX_NAME_CHARS = 120;
/** The manifest folder, plus a name the ZIP writer would silently drop. */
const RESERVED_ENTRIES = ["PANTHEON-REVIEW", "__PROTO__"];
const DEVICE_NAME = /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(COM|LPT)[0-9\u00b9\u00b2\u00b3])$/i;

export interface SubmissionGap {
  kind: "criterion" | "deliverable" | "review";
  name: string;
  status: string;
  reason: string;
}

function checkName(name: string): void {
  const refuse = (why: string) => {
    throw new Error(`${JSON.stringify(name)} ${why}, so the package was not created.`);
  };
  const length = Array.from(name).length;
  if (length === 0 || length > MAX_NAME_CHARS) refuse(`is not 1 to ${MAX_NAME_CHARS} characters long`);
  if (/[<>:"/\\|?*\p{Cc}\p{Cs}]/u.test(name)) refuse("contains a character Windows does not allow in a file name");
  if (/^[. ]|[. ]$/.test(name)) refuse("starts or ends with a dot or a space");
  // Windows applies the device-name rule to the text before the first dot.
  if (DEVICE_NAME.test(name.split(".")[0].replace(/ +$/, ""))) refuse("is a name Windows reserves for a device");
  if (RESERVED_ENTRIES.includes(name.toUpperCase())) refuse("is a name Pantheon reserves");
}

/** Validates everything before any bytes are copied into the package. */
function checkFiles(files: ReviewFile[]): void {
  if (files.length === 0) throw new Error("Select at least one file to package.");
  if (files.length > MAX_FILES) throw new Error(`Select no more than ${MAX_FILES} files.`);
  const seen = new Set<string>();
  let total = 0;
  for (const file of files) {
    checkName(file.name);
    const key = file.name.normalize("NFC").toUpperCase();
    if (seen.has(key)) throw new Error(`Two selected files are named ${JSON.stringify(file.name)} (Windows ignores case). Rename one and try again.`);
    seen.add(key);
    if (file.bytes.byteLength > MAX_FILE_BYTES) throw new Error(`${JSON.stringify(file.name)} is larger than 16 MiB, so the package was not created.`);
    total += file.bytes.byteLength;
  }
  if (total > MAX_TOTAL_BYTES) throw new Error("The selected files total more than 48 MiB, so the package was not created.");
}

export function findGaps(names: Set<string>, review: ReviewResult): SubmissionGap[] {
  const gaps: SubmissionGap[] = [];
  if (!review.deliverables.length) gaps.push({kind:"review", name:"Required deliverables", status:"unverified", reason:"No required submission files were identified in the selected instructions."});
  if (review.grade && review.grade.earned === null) gaps.push({kind:"review",name:"Formative grade",status:"unverified",reason:review.grade.explanation});
  if (review.criteria.length === 0) {
    gaps.push({ kind: "review", name: "Criteria", status: "unverified", reason: "No criteria were reviewed." });
  }
  for (const { name, status, explanation, evidence } of review.criteria) {
    const absent = [...new Set(evidence.map(item => item.filename).filter(filename => !names.has(filename)))];
    if (status !== "met") {
      gaps.push({ kind: "criterion", name, status, reason: explanation });
    } else if (evidence.length === 0) {
      gaps.push({ kind: "criterion", name, status: "unverified", reason: "Marked as met without any evidence." });
    }
    if (absent.length > 0) {
      gaps.push({ kind: "criterion", name, status: "unverified", reason: `Evidence refers to files that are not in this package: ${absent.join(", ")}` });
    }
  }
  for (const { name, status, reason } of review.deliverables) {
    if (status !== "present") gaps.push({ kind: "deliverable", name, status, reason });
  }
  return gaps;
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Builds the ZIP in memory. `draft` is true when the review records any gap. */
export async function buildSubmission(files: ReviewFile[], review: ReviewResult): Promise<{ bytes: Uint8Array; draft: boolean }> {
  checkFiles(files);
  // Copy before the first await, so later changes to the caller's data cannot alter the package.
  const originals = files.map(file => ({ name: file.name, bytes: new Uint8Array(file.bytes) }));
  const gaps = findGaps(new Set(originals.map(file => file.name)), review);
  const draft = gaps.length > 0;
  // Fields are listed one by one so nothing else attached to the review reaches the package.
  const criteria = review.criteria.map(({ name, weight, status, explanation, evidence }) => ({
    name, weight, status, explanation,
    evidence: evidence.map(({ filename, location, quote }) => ({ filename, location, quote })),
  }));
  const deliverables = review.deliverables.map(({ name, status, reason }) => ({ name, status, reason }));

  const listed = [];
  for (const file of originals) {
    listed.push({ name: file.name, size: file.bytes.byteLength, sha256: await sha256(file.bytes) });
  }

  const manifest = strToU8(JSON.stringify({
    format: "pantheon-review",
    version: 1,
    ...(review.grade ? { formativeGrade: review.grade } : {}),
    createdAt: new Date().toISOString(),
    draft,
    notice: draft
      ? "DRAFT PACKAGE. The review found gaps, listed under \"gaps\". Resolve or check them before you submit."
      : "The review recorded no gaps. Check the files against the brief before you submit.",
    files: listed,
    gaps,
    criteria,
    deliverables,
  }, null, 2));
  if (manifest.byteLength > MAX_MANIFEST_BYTES) throw new Error("The review is larger than 1 MiB, so the package was not created.");

  const entries: Record<string, Uint8Array> = Object.create(null);
  for (const file of originals) entries[file.name] = file.bytes;
  entries[MANIFEST_PATH] = manifest;
  // Stored without compression: most originals are already compressed, and this keeps the app responsive.
  return { bytes: zipSync(entries, { level: 0 }), draft };
}

/** Saves the package under `exports` in the D: workspace and resolves to its absolute path. */
export async function exportSubmission(files: ReviewFile[], review: ReviewResult): Promise<string> {
  if (!isTauri()) throw new Error("Submission packages can only be saved from the Pantheon desktop app.");
  const { bytes, draft } = await buildSubmission(files, review);
  // The bytes travel as the raw request body. Rust chooses the file name and folder.
  return invoke<string>("export_submission", bytes, { headers: { "x-pantheon-package": draft ? "draft" : "complete" } });
}

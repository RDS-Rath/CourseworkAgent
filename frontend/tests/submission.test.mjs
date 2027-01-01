import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { load } from "./load.mjs";

const { buildSubmission, exportSubmission, MANIFEST_PATH, MAX_FILES, MAX_FILE_BYTES } = await load("../src/review/submission.ts");

const file = (name, bytes = new TextEncoder().encode("studio")) => ({ name, bytes, passages: [] });
const complete = () => ({
  criteria: [{ name: "Spatial layout", weight: 40, status: "met", explanation: "Plan supplied.", evidence: [{ filename: "plan.pdf", location: "page 1", quote: "12 m x 8 m" }] }],
  deliverables: [{ name: "Floor plan", status: "present", reason: "plan.pdf" }],
});
const manifestOf = bytes => JSON.parse(strFromU8(unzipSync(bytes)[MANIFEST_PATH]));

test("keeps exact names and original bytes beside the manifest", async () => {
  const binary = Uint8Array.from({ length: 512 }, (_, i) => i % 256);
  const files = [file("plan.pdf", binary), file("Résumé notes (v2).DOCX"), file("empty.txt", new Uint8Array())];
  const { bytes, draft } = await buildSubmission(files, complete());
  const entries = unzipSync(bytes);
  assert.equal(draft, false);
  assert.deepEqual(Object.keys(entries).sort(), [...files.map(item => item.name), MANIFEST_PATH].sort());
  for (const item of files) assert.deepEqual(entries[item.name], item.bytes);
  const manifest = manifestOf(bytes);
  assert.equal(manifest.draft, false);
  assert.deepEqual(manifest.gaps, []);
  assert.deepEqual(manifest.files[0], { name: "plan.pdf", size: 512, sha256: createHash("sha256").update(binary).digest("hex") });
  assert.doesNotMatch(strFromU8(entries[MANIFEST_PATH]), /passages/);
});

test("marks a draft and documents every gap", async () => {
  const review = complete();
  review.criteria.push({ name: "Rationale", weight: null, status: "missing", explanation: "No rationale found.", evidence: [] });
  review.deliverables.push({ name: "Room schedule", status: "unverified", reason: "Could not read it." });
  const { bytes, draft } = await buildSubmission([file("plan.pdf")], review);
  const manifest = manifestOf(bytes);
  assert.equal(draft, true);
  assert.equal(manifest.draft, true);
  assert.match(manifest.notice, /^DRAFT PACKAGE/);
  assert.deepEqual(manifest.gaps.map(gap => [gap.name, gap.status]), [["Rationale", "missing"], ["Room schedule", "unverified"]]);
});

test("unsupported claims of success are gaps", async () => {
  // The evidence cites plan.pdf, which is not selected.
  assert.equal((await buildSubmission([file("other.pdf")], complete())).draft, true);
  const bare = complete();
  bare.criteria[0].evidence = [];
  assert.equal((await buildSubmission([file("plan.pdf")], bare)).draft, true);
  assert.equal((await buildSubmission([file("plan.pdf")], { criteria: [], deliverables: [] })).draft, true);
  for (const status of ["partial", "unverified"]) {
    const review = complete();
    review.criteria[0].status = status;
    assert.equal((await buildSubmission([file("plan.pdf")], review)).draft, true, status);
  }
});

test("rejects unsafe and reserved names", async () => {
  const names = [
    "", ".", "..", ".hidden", "a/b.txt", "a\\b.txt", "../evil.txt", "C:evil.txt", "notes.txt:stream", "bell\u0007.txt",
    "bad?.txt", "trailing.", "trailing ", " leading", "CON", "con.md", "nul .txt", "COM1.md", "lpt9.csv", "COM\u00b9.txt",
    "pantheon-review", "Pantheon-Review", "__proto__", "lone\ud800.txt", `${"a".repeat(117)}.txt`,
  ];
  for (const name of names) {
    await assert.rejects(buildSubmission([file(name)], complete()), /not created/, JSON.stringify(name));
  }
});

test("rejects names that collide on Windows", async () => {
  for (const [a, b] of [["plan.pdf", "plan.pdf"], ["Plan.pdf", "plan.PDF"], ["caf\u00e9.txt", "cafe\u0301.txt"]]) {
    await assert.rejects(buildSubmission([file(a), file(b)], complete()), /Two selected files/);
  }
});

test("enforces file count and size bounds", async () => {
  await assert.rejects(buildSubmission([], complete()), /at least one/);
  const many = Array.from({ length: MAX_FILES + 1 }, (_, i) => file(`${i}.txt`));
  await assert.rejects(buildSubmission(many, complete()), /no more than/);
  await assert.rejects(buildSubmission([file("big.bin", new Uint8Array(MAX_FILE_BYTES + 1))], complete()), /16 MiB/);
  const big = new Uint8Array(MAX_FILE_BYTES);
  await assert.rejects(buildSubmission(["a", "b", "c", "d"].map(name => file(name, big)), complete()), /48 MiB/);
  const verbose = complete();
  verbose.criteria[0].explanation = "x".repeat(1024 * 1024);
  await assert.rejects(buildSubmission([file("plan.pdf")], verbose), /1 MiB/);
});

test("saves only through the desktop command", async () => {
  await assert.rejects(exportSubmission([file("plan.pdf")], complete()), /desktop app/);
  const calls = [];
  globalThis.isTauri = true;
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (command, payload, options) => {
    calls.push({ command, payload, options });
    return "D:\\saved.zip";
  } } };
  try {
    assert.equal(await exportSubmission([file("plan.pdf")], complete()), "D:\\saved.zip");
    await exportSubmission([file("other.pdf")], complete());
  } finally {
    delete globalThis.isTauri;
    delete globalThis.window;
  }
  assert.deepEqual(calls.map(call => call.command), ["export_submission", "export_submission"]);
  assert.deepEqual(calls.map(call => call.options.headers["x-pantheon-package"]), ["complete", "draft"]);
  assert.ok(unzipSync(calls[0].payload)["plan.pdf"]);
});

test("a grading key without submission requirements produces only a draft",async () => {
  const review = complete();
  review.deliverables = [];
  const result = await buildSubmission([file("plan.pdf")], review);
  assert.equal(result.draft,true);
  assert.equal(manifestOf(result.bytes).gaps[0].name,"Required deliverables");
});
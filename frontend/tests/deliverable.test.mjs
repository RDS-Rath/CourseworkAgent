import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./load.mjs";

const rules = await load("../src/deliverable.ts");
const { reducer, initialState } = await load("../src/state.ts");
const { serializeState, parseSnapshot } = await load("../src/snapshot.ts");
const { generateDeliverable } = await load("../src/assistant/generateDeliverable.ts");

const wrap = body => `<<<FILE>>>\n${body}\n<<<END>>>`;
const work = state => state.projects[0].docs;
const accept = (state, proposal) => reducer(state, { type: "acceptDeliverable", projectId: 1, proposal });

function fixture() {
  return reducer(initialState, {
    type: "createProject", draft: { title: "Garden", institution: "", module: "" },
    files: [{ filename: "brief.md", content: "Submit a planting table with a shade column." }], now: new Date(0),
  });
}

const created = () => accept(fixture(), { filename: "plan.md", body: "one\ntwo", base: null });
const target = state => rules.deliverableTarget(work(state), "PLAN.md", null);
const edit = (state, body) => reducer(state, { type: "setDocBody", projectId: 1, docId: work(state)[0].id, body });

test("accepts safe text names and rejects unsafe or binary ones", () => {
  for (const name of ["report.md", "data set.csv", "main.py", "lab.ipynb", "a.DOCX", "slides.pptx"]) assert.equal(rules.filenameProblem(name), null, name);
  for (const name of ["", "report", "../a.md", "a\\b.md", "a:b.md", "CON.txt", "lpt1.csv", "a.md.", " a.md", ".env", "a\u202etxt.py", "x.unknown"]) {
    assert.ok(rules.filenameProblem(name), JSON.stringify(name));
  }
  for (const name of ["a.pdf", "a.xlsx", "a.png", "a.zip"]) assert.match(rules.filenameProblem(name), /binary/, name);
});

test("validates notebooks and JSON", () => {
  const cell = { cell_type: "code", metadata: {}, source: ["print(1)"], outputs: [], execution_count: null };
  const notebook = { nbformat: 4, nbformat_minor: 4, metadata: {}, cells: [cell] };
  assert.equal(rules.contentProblem("a.ipynb", JSON.stringify(notebook)), null);
  assert.match(rules.contentProblem("a.ipynb", "print(1)"), /valid JSON/);
  assert.match(rules.contentProblem("a.ipynb", "{}"), /notebook/);
  assert.match(rules.contentProblem("a.ipynb", JSON.stringify({ ...notebook, cells: [{ ...cell, outputs: undefined }] })), /outputs/);
  assert.match(rules.contentProblem("a.ipynb", JSON.stringify({ ...notebook, nbformat_minor: 5 })), /unique id/);
  assert.ok(rules.contentProblem("a.json", "{"));
  assert.ok(rules.contentProblem("a.txt", "a\u0000b"));
});

test("extracts the file and refuses a cut-off reply", () => {
  assert.deepEqual(rules.extractFile("a.py", wrap("  x = 1\r\ny = 2")), { body: "  x = 1\ny = 2", warnings: [] });
  assert.equal(rules.extractFile("a.py", "```python\nx = 1\n```").body, "x = 1");
  assert.equal(rules.extractFile("a.md", "```sh\nls\n```\ntext\n```sh\npwd\n```").body.startsWith("```sh"), true);
  assert.deepEqual(rules.extractFile("a.py", "x = 1"), { body: "x = 1", warnings: [] });
  assert.throws(() => rules.extractFile("a.py", "<<<FILE>>>\nx = 1"), /cut off/);
  assert.throws(() => rules.extractFile("a.py", wrap("")), /empty/);
});

test("grounds a request in the project and sends the current file in full", async () => {
  const state = edit(created(), "keep me\n" + "x".repeat(4000));
  const project = state.projects[0];
  let seen;
  const result = await generateDeliverable(
    { project, documents: project.docs, activeDocId: null, filename: "Plan.md", requirements: "Add shade" },
    async (system, messages) => { seen = { system, messages }; return wrap("new text"); },
  );
  assert.match(seen.system, /planting table with a shade column/);
  assert.ok(seen.messages[0].content.includes(project.docs[0].body));
  assert.ok(seen.messages[0].content.endsWith("Add shade"));
  assert.equal(result.base.docId, project.docs[0].id);
  assert.equal(work(state)[0].body, project.docs[0].body, "generation does not write to Work");
  let called = false;
  await assert.rejects(generateDeliverable(
    { project, documents: project.docs, activeDocId: null, filename: "a.pdf", requirements: "x" },
    async () => { called = true; return ""; }), /binary/);
  assert.equal(called, false);
});

const draft = (filename, requirements, replies, options) => {
  const calls = [];
  const project = fixture().projects[0];
  const result = generateDeliverable(
    { project, documents: [], activeDocId: null, filename, requirements },
    async (system, messages) => {
      calls.push({ system, messages });
      const reply = replies[calls.length - 1];
      if (reply instanceof Error) throw reply;
      return reply;
    },
    options,
  );
  return result.then(value => ({ ...value, calls }));
};

const thin = "# Watering\n- Timing\n- Soil";
const full = "# Watering\n- Water early because less is lost to evaporation.\n- Check soil moisture by hand before watering.";
const ask = "One slide that explains when to water and gives a check.";

test("flags headings, bare labels and missing reasons or checks in Office drafts", () => {
  assert.equal(rules.officeProblems("a.pptx", thin, ask).length, 4);
  assert.deepEqual(rules.officeProblems("a.pptx", full, ask), []);
  assert.match(rules.officeProblems("a.docx", "# Report\n\n## Method\n", "A report").join(" "), /"Method" has a heading and nothing/);
  assert.deepEqual(rules.officeProblems("a.docx", "# Report\n\n## Method\nWe compared two beds.", "A report"), []);
  assert.match(rules.officeProblems("a.pptx", `${full}\n# Extra\n- More detail is given here.`, ask).join(" "), /allows 1 slide/);
  assert.deepEqual(rules.officeProblems("a.pptx", "# Terms\n- Mulch\n- Loam", "Keywords only"), []);
  assert.deepEqual(rules.officeProblems("a.md", thin, ask), []);
  // A revision does not report thin sections that were already in the file.
  assert.deepEqual(rules.officeProblems("a.docx", "# Notes\n", "Add a date", "# Notes\n"), []);
});

test("sends at most one permitted follow-up for a thin draft", async () => {
  const fixed = await draft("talk.pptx", ask, [thin, full], { followUp: true });
  assert.equal(fixed.calls.length, 2);
  assert.match(fixed.calls[0].system, /one slide means one # heading/);
  assert.equal(fixed.calls[1].messages[1].content, thin);
  assert.match(fixed.calls[1].messages[2].content, /bare labels/);
  assert.equal(fixed.body, full);
  assert.deepEqual(fixed.review, []);

  const still = await draft("talk.pptx", ask, [thin, thin], { followUp: true });
  assert.equal(still.calls.length, 2);
  assert.ok(still.review.length);
  assert.match(still.followUp, /did not improve/);
});

test("keeps the first draft and its feedback when the follow-up fails or is not permitted", async () => {
  for (const second of [new Error("Model stopped."), "<<<FILE>>>\ncut"]) {
    const result = await draft("talk.pptx", ask, [thin, second], { followUp: true });
    assert.equal(result.body, thin);
    assert.ok(result.review.length);
    assert.match(result.followUp, /follow-up failed/);
  }
  const billed = await draft("talk.pptx", ask, [thin]);
  assert.equal(billed.calls.length, 1);
  assert.match(billed.followUp, /No second request/);
  const code = await draft("a.py", ask, ["x = 1"], { followUp: true });
  assert.equal(code.calls.length, 1);
  assert.deepEqual(code.review, []);
});

test("accepting a revision keeps manual edits as a version", () => {
  const edited = edit(created(), "my edit");
  const next = accept(edited, { filename: "plan.md", body: "generated", base: target(edited) });
  assert.equal(work(next).length, 1);
  assert.equal(work(next)[0].body, "generated");
  assert.deepEqual(work(next)[0].versions, ["my edit"]);
});

test("a stale preview cannot overwrite a concurrent edit, even one typed back", () => {
  const start = created();
  const proposal = { filename: "plan.md", body: "generated", base: target(start) };
  for (const changed of [edit(start, "my edit"), edit(edit(start, "my edit"), "one\ntwo")]) {
    assert.ok(rules.deliverableConflict(work(changed), proposal));
    assert.equal(accept(changed, proposal), changed);
  }
});

test("a new file preview is refused once that name exists", () => {
  const state = created();
  assert.equal(accept(state, { filename: "Plan.MD", body: "other", base: null }), state);
});

test("restore is guarded, undoable and persisted", () => {
  const first = created();
  const second = accept(first, { filename: "plan.md", body: "three", base: target(first) });
  const restore = (state, version, expectedRevision = work(state)[0].revision) =>
    reducer(state, { type: "restoreWorkVersion", projectId: 1, docId: work(state)[0].id, version, expectedRevision });
  assert.equal(work(restore(second, 0, 0))[0].body, "three");
  const restarted = parseSnapshot(serializeState(restore(second, 0)));
  assert.equal(work(restarted)[0].body, "one\ntwo");
  assert.deepEqual(work(restarted)[0].versions, ["one\ntwo", "three"]);
  assert.equal(work(restore(restarted, 1))[0].body, "three");
});

test("history is bounded and older snapshots still load", () => {
  let doc = { id: 1, title: "a.txt", body: "0" };
  for (let n = 1; n <= 15; n += 1) doc = rules.reviseDoc(doc, String(n));
  assert.equal(doc.versions.length, rules.MAX_VERSIONS);
  assert.equal(doc.versions[0], "5");
  const state = reducer(fixture(), { type: "newDoc", projectId: 1 });
  assert.deepEqual(work(parseSnapshot(serializeState(state))), work(state));
});

test("diff marks added and removed lines", () => {
  assert.deepEqual(rules.diffLines("a\nb\nc", "a\nx\nc").map(line => line.kind + " " + line.text),
    ["same a", "remove b", "add x", "same c"]);
});

test("removes a local model's shortened envelope around Office content", () => {
  const result = rules.extractFile("slides.pptx", "<<<FILE>>\n# Workshop\n- 48 mÃ‚Â²\n<<<END>>");
  assert.equal(result.body, "# Workshop\n- 48 mÃ‚Â²");
});

test("checks an explicit slide count without padding a maximum", () => {
  const draft = "# Findings\n- The observations suggest a second site visit.";
  assert.ok(rules.officeProblems("brief.pptx", draft, "Prepare a four-slide briefing").some(issue => issue.includes("4 slides")));
  assert.equal(rules.officeProblems("brief.pptx", draft, "Up to four slides").length, 0);
});

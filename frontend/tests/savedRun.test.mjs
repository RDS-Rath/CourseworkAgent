import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./load.mjs";

const { reducer, initialState } = await load("../src/state.ts");
const { serializeState, parseSnapshot } = await load("../src/snapshot.ts");

function fixture() {
  let state = reducer(initialState, {
    type: "createProject",
    draft: { title: "Garden", institution: "", module: "" },
    files: [{ filename: "brief.txt", content: "Brief" }],
    now: new Date("2027-01-01T00:00:00Z"),
  });
  const projectId = state.projects[0].id;
  state = reducer(state, { type: "newDoc", projectId, initial: { title: "Plan", body: "Original" } });
  return { state, projectId, docId: state.projects[0].docs[0].id };
}

test("agents sharing one baseline cannot overwrite the accepted proposal", () => {
  const { state, projectId, docId } = fixture();
  const apply = (from, body) => reducer(from, { type: "applyProposal", projectId, docId, body, expectedBody: "Original" });
  const first = apply(state, "Specialist A");
  assert.equal(first.projects[0].docs[0].body, "Specialist A");
  assert.equal(apply(first, "Specialist B").projects[0].docs[0].body, "Specialist A");
  const edited = reducer(state, { type: "setDocBody", projectId, docId, body: "Student edit" });
  assert.equal(apply(edited, "Agent edit").projects[0].docs[0].body, "Student edit");
});

test("a run and its pending question are restored from the snapshot", () => {
  const { state, projectId, docId } = fixture();
  const run = {
    provider: "openai", model: "test", status: "decision", outputs: ["Plan"], decision: "",
    question: "Which site?", revision: "r1", autonomous: false, target: { id: docId, body: "Original" },
  };
  const saved = reducer(state, { type: "saveGuidedRun", projectId, run });
  const restored = parseSnapshot(serializeState(saved)).projects[0].assistant.run;
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), run);
});

test("a reply citing a whole short brief can be saved", () => {
  const { state, projectId } = fixture();
  const sourceId = state.projects[0].sources[0].id;
  const messages = [{ role: "assistant", content: "Reply", refs: [{ sourceId, start: 0, end: 8000 }] }];
  const saved = reducer(state, { type: "setAssistantMessages", projectId, messages });
  assert.doesNotThrow(() => serializeState(saved));
});

test("restoring a specialist proposal keeps the accepted edit in Work history", () => {
  const { state, projectId, docId } = fixture();
  const applied = reducer(state, { type: "applyProposal", projectId, docId, expectedBody: "Original", body: "Specialist edit" });
  const accepted = applied.projects[0].docs[0];
  assert.equal(accepted.body, "Specialist edit");
  const restored = reducer(applied, { type: "restoreWorkVersion", projectId, docId, version: 0, expectedRevision: accepted.revision });
  const doc = restored.projects[0].docs[0];
  assert.equal(doc.body, "Original");
  assert.deepEqual(doc.versions, ["Original", "Specialist edit"]);
});

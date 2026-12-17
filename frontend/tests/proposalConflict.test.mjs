import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";

const source = new URL("../src/state.ts", import.meta.url);
const built = buildSync({entryPoints:[fileURLToPath(source)], bundle:true, write:false, format:"esm", platform:"node"});
const { reducer, initialState } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));

function fixture() {
  return { ...initialState, projects: [{ id: 1, docs: [{ id: 2, title: "Plan", body: "Original" }] }] };
}
function apply(state, body, expectedBody = "Original") {
  return reducer(state, { type: "applyProposal", projectId: 1, docId: 2, body, expectedBody });
}

test("agents sharing one baseline cannot overwrite the accepted proposal", () => {
  const first = apply(fixture(), "Specialist A");
  assert.equal(first.projects[0].docs[0].body, "Specialist A");
  const second = apply(first, "Specialist B");
  assert.equal(second.projects[0].docs[0].body, "Specialist A");
});

test("a user edit made after delegation survives proposal application", () => {
  const edited = reducer(fixture(), { type: "setDocBody", projectId: 1, docId: 2, body: "Student edit" });
  assert.equal(apply(edited, "Agent edit").projects[0].docs[0].body, "Student edit");
});

test("restoring the old Work text preserves the current version", () => {
  const first = apply(fixture(), "Specialist edit");
  const restored = reducer(first, { type: "restoreWorkVersion", projectId: 1, docId: 2, version: 0 });
  assert.equal(restored.projects[0].docs[0].body, "Original");
  assert.deepEqual(restored.projects[0].docs[0].versions, ["Original", "Specialist edit"]);
});

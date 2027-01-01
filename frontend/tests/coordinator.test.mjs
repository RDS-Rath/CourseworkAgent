import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./load.mjs";

const { runStages } = await load("../src/assistant/coordinator.ts");

const fresh = (patch) => ({
  provider: "magnitude", model: "test", status: "paused", outputs: [], decision: "", question: "", revision: "r1", ...patch,
});
const control = () => {
  const abort = new AbortController();
  return { pause: false, signal: abort.signal, abort: () => abort.abort() };
};
function recorder(reply = () => "Reply") {
  const prompts = [];
  const saves = [];
  return {
    prompts, saves,
    ask: async (content) => { prompts.push(content); return reply(prompts.length); },
    save: (run) => saves.push(run),
    last: () => saves[saves.length - 1],
  };
}

test("a decision survives restart and the answer reaches later agents", async () => {
  const first = recorder(() => "Plan.\nDECISION: Reading space or habitat?");
  assert.equal(await runStages(fresh(), first.ask, first.save, control()), "decision");
  const restored = JSON.parse(JSON.stringify(first.last()));
  assert.equal(restored.question, "Reading space or habitat?");

  const unanswered = recorder();
  assert.equal(await runStages(restored, unanswered.ask, unanswered.save, control()), "decision");
  assert.equal(unanswered.prompts.length, 0);

  const second = recorder();
  assert.equal(await runStages({ ...restored, decision: "Habitat" }, second.ask, second.save, control()), "done");
  assert.equal(second.prompts.length, 3);
  assert.ok(second.prompts.every((prompt) => prompt.includes("Student direction: Habitat")));
  assert.equal(second.last().outputs.length, 3);
});

test("specialists run concurrently from the same document", async () => {
  const waiting = [];
  const run = recorder();
  const ask = (content) => content.includes("Focus on")
    ? new Promise((resolve) => {
        waiting.push({ content, resolve });
        // Neither reply is released until both requests are in flight.
        if (waiting.length === 2) waiting.forEach((item, i) => item.resolve("Proposal " + i));
      })
    : Promise.resolve("Reply");
  const start = fresh({ autonomous: true, target: { id: 2, body: "x".repeat(2400) + " END" } });
  assert.equal(await runStages(start, ask, run.save, control(), 1000), "done");
  assert.deepEqual(run.last().proposals, ["Proposal 0", "Proposal 1"]);
  assert.ok(waiting.every((item) => item.content.endsWith(" END") && !item.content.includes("170 words")));
});

test("pause keeps the finished step and resume does not repeat it", async () => {
  const state = control();
  const first = recorder(() => { state.pause = true; return "Plan"; });
  assert.equal(await runStages(fresh(), first.ask, first.save, state), "paused");
  assert.deepEqual(first.last().outputs, ["Plan"]);
  const second = recorder();
  assert.equal(await runStages(first.last(), second.ask, second.save, control()), "done");
  assert.equal(second.prompts.length, 3);
  assert.equal(second.last().outputs[0], "Plan");
});

test("cancel stops waiting, discards the reply and cannot be resumed", async () => {
  const state = control();
  const run = recorder();
  const outcome = runStages(fresh(), () => new Promise(() => {}), run.save, state);
  state.abort();
  assert.equal(await outcome, "cancelled");
  assert.equal(run.last().status, "cancelled");
  assert.deepEqual(run.last().outputs, []);
  const again = recorder();
  assert.equal(await runStages(run.last(), again.ask, again.save, control()), "cancelled");
  assert.equal(again.prompts.length, 0);
});

test("a stalled model times out and leaves the last checkpoint", async () => {
  const run = recorder();
  let calls = 0;
  const ask = () => (++calls === 1 ? Promise.resolve("Plan") : new Promise(() => {}));
  await assert.rejects(runStages(fresh(), ask, run.save, control(), 20), /run-timeout/);
  assert.equal(run.last().status, "paused");
  assert.deepEqual(run.last().outputs, ["Plan"]);
});

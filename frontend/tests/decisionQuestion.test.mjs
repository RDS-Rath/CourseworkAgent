import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./load.mjs";

const { decisionQuestion } = await load("../src/assistant/decisionQuestion.ts");
const { pickProvider } = await load("../src/assistant/models.ts");

test("guided runs stop for a decision and autonomous runs continue", () => {
  const reply = "Proposed plan.\nDECISION: Reading space or habitat?";
  assert.equal(decisionQuestion(reply, false), "Reading space or habitat?");
  assert.equal(decisionQuestion(reply, true), undefined);
});

test("a missing prompt does not interrupt a guided run", () => {
  assert.equal(decisionQuestion("The brief specifies the topic.", false), undefined);
  assert.equal(decisionQuestion("DECISION:  ", false), undefined);
});

test("Magnitude is used until another provider is chosen", () => {
  assert.equal(pickProvider(null), "magnitude");
  assert.equal(pickProvider("unknown"), "magnitude");
  assert.equal(pickProvider("ollama"), "ollama");
});

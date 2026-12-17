import { strict as assert } from "node:assert";
import { test } from "node:test";
import { decisionQuestion } from "../src/assistant/decisionQuestion.ts";

test("guided runs stop for a decision and autonomous runs continue", () => {
  const reply = "Proposed plan.\nDECISION: Reading space or habitat?";
  assert.equal(decisionQuestion(reply, false), "Reading space or habitat?");
  assert.equal(decisionQuestion(reply, true), undefined);
});

test("a missing prompt does not interrupt a guided run", () => {
  assert.equal(decisionQuestion("The brief specifies the topic.", false), undefined);
  assert.equal(decisionQuestion("DECISION:  ", false), undefined);
});

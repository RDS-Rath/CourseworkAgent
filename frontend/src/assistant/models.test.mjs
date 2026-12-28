import assert from "node:assert/strict";
import test from "node:test";
import { pickModel } from "./models.ts";

const models = [{ name: "first" }, { name: "second" }];

test("keeps a saved model that is still offered", () => {
  assert.equal(pickModel("second", models), "second");
});

test("falls back to the first model, or none", () => {
  assert.equal(pickModel("retired", models), "first");
  assert.equal(pickModel(null, models), "first");
  assert.equal(pickModel("second", []), "");
});

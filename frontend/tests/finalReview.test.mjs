import test from "node:test";
import assert from "node:assert/strict";
import {load} from "./load.mjs";

const {assess} = await load("../src/review/assess.ts");
const file = {name:"Design rationale.txt", bytes:new TextEncoder().encode("Design choices matter."), passages:[{location:"Line 1",text:"Design choices matter."}]};
const localOnly = async () => {throw Error("Checklist reviews must run locally.");};
const brief = "Deliverables\nSubmit a 3-word design rationale.\nMarking criteria\nReasoning: 100%";
const rubric = "Reasoning (100 points)\n100 points: The rationale contains 3 words.";

test("local scoring reconciles the brief, checks and selected file",async()=>{
  const result = await assess(brief+"\n"+rubric,[file],localOnly);
  assert.equal(result.grade.earned,100);
  assert.equal(result.criteria[0].status,"met");
  assert.equal(result.deliverables[0].status,"present");
});
test("a supplemental key cannot replace conflicting weights from the brief",async()=>{
  const result = await assess(brief.replace("100%","70%")+"\n"+rubric,[file],localOnly);
  assert.equal(result.grade,undefined);
  assert.equal(result.criteria[0].status,"unverified");
  assert.match(result.criteria[0].explanation,/conflict/i);
});

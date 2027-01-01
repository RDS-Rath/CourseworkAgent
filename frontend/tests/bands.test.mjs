import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./load.mjs";

const { assessBands, MAX_BAND_PROMPT_CHARS } = await load("../src/review/bands.ts");

const brief = `# Outbreak investigation
## Marking rubric (100 points)
Explanation of transmission (60 points)
60 points: Identifies the likely route and justifies it with case data.
30 points: Identifies a route with limited justification.
0 points: No plausible route is identified.

Recommendations (40 points)
- 40 points: Proposes a control measure linked to the route, with a way to check it.
- 20 points: Proposes a general control measure.
- 0 points: No control measure is proposed.`;

const text = "Cases cluster around the east well, so water is the likely route.\nClose the east well and retest samples weekly.";
const file = (body = text) => ({ name: "findings.docx", bytes: new Uint8Array([0x50, 0x4b]), passages: [{ location: "Section: Findings", text: body }] });
const answer = (score, quote, extra = {}) => JSON.stringify({
  score, certain: true, conflicting: false, reason: "Matches the band.", evidence: [{ passage: 1, quote }], ...extra,
});
const route = "water is the likely route";
const control = "Close the east well and retest samples weekly.";
const good = async (system, user) => user.includes("Criterion: Explanation") ? answer(60, route) : answer(20, control);
const never = async () => { throw new Error("The model should not be called."); };

test("chooses one band per criterion and cites the passage", async () => {
  let calls = 0;
  const grade = await assessBands(brief, [file()], (...args) => { calls++; return good(...args); });
  assert.equal(calls, 2);
  assert.equal(grade.earned, 80);
  assert.equal(grade.possible, 100);
  assert.deepEqual(grade.criteria.map(c => [c.name, c.earned, c.possible]), [
    ["Explanation of transmission", 60, 60],
    ["Recommendations", 20, 40],
  ]);
  assert.deepEqual(grade.criteria[0].checks[0].evidence, [{ filename: "findings.docx", location: "Section: Findings", quote: route }]);
});

test("checklists, mixtures and incomplete rubrics are not banded", async () => {
  const rubrics = [
    "Method (100 points)\n50 points: States a method.\n50 points: States a sample size.",
    "Method (100 points)\n100 points: States a method.",
    brief.replace("- 0 points: No control measure is proposed.", ""),
    brief.replace("- 20 points:", "- 40 points:"),
    brief.replace("30 points:", "30-50 points:"),
    brief.replace("(40 points)", "(30 points)"),
    brief.replace("Recommendations (40 points)", "Explanation of transmission (40 points)"),
    brief + "\nReferences (10 points)",
    "20 points: Orphaned level.\n" + brief,
  ];
  for (const rubric of rubrics) assert.equal(await assessBands(rubric, [file()], never), null, rubric);
});

test("unconfirmed or uncertain choices get no mark and no total", async () => {
  const replies = [
    answer(45, route),
    answer("60", route),
    answer(null, route),
    answer(60, route, { certain: false }),
    answer(60, route, { conflicting: true }),
    answer(60, "air is the likely route"),
    answer(60, route, { evidence: [{ passage: 2, quote: route }] }),
    answer(60, route, { evidence: [] }),
    "60 points",
  ];
  for (const reply of replies) {
    const grade = await assessBands(brief, [file()], async () => reply);
    assert.equal(grade.earned, null, reply);
    assert.ok(grade.criteria.every(c => c.earned === null && !c.checks[0].evidence.length), reply);
  }
});

test("unread content blocks lower bands", async () => {
  const grade = await assessBands(brief, [file(text + "\n[Chart not read]")], good);
  assert.deepEqual(grade.criteria.map(c => c.earned), [60, null]);
  assert.equal(grade.earned, null);
});

test("long, absent or unobservable work is not sent or marked", async () => {
  const long = await assessBands(brief, [file("case data ".repeat(MAX_BAND_PROMPT_CHARS))], never);
  assert.equal(long.earned, null);
  assert.match(long.criteria[0].checks[0].reason, /too long/);
  assert.equal((await assessBands(brief, [], never)).earned, null);
  const visual = "Map (100 points)\n100 points: The diagram locates every case.\n0 points: No diagram.";
  assert.equal((await assessBands(visual, [file()], never)).earned, null);
});

test("stops after repeated request failures", async () => {
  const rubric = [1, 2, 3, 4].map(i => `Aspect ${i} (25 points)\n25 points: Clear.\n0 points: Absent.`).join("\n");
  let calls = 0;
  const grade = await assessBands(rubric, [file()], async () => { calls++; throw new Error("offline"); });
  assert.equal(calls, 2);
  assert.equal(grade.earned, null);
});

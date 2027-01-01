import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./load.mjs";

const { assess, MAX_CRITERIA } = await load("../src/review/assess.ts");

const brief = `# Garden assignment
## Deliverables
- A design report
- A floor plan drawing
- A slide deck
## Marking criteria
- Planting rationale (60%)
- Access route (40%)`;

const signatures = { docx: [0x50, 0x4b, 3, 4], pptx: [0x50, 0x4b, 3, 4], png: [0x89, 0x50, 0x4e, 0x47] };
const file = (name, text = "", location = "Page 1") => ({
  name,
  bytes: new Uint8Array(signatures[name.split(".").pop()] ?? [1]),
  passages: text ? [{ location, text }] : [],
});
const report = file("report.docx", "Native planting suits the shaded bed because light is limited.", "Section: Planting");
const reply = (status, quote) => `STATUS: ${status}\nQUOTE: P1 | ${quote}\nWHY: The report explains the choice.`;
const statuses = result => Object.fromEntries(result.deliverables.map(item => [item.name, item.status]));
const never = async () => { throw new Error("The model should not be called."); };

test("reads weights and keeps only evidence found at the cited location", async () => {
  const prompts = [];
  const result = await assess(brief, [report], async (system, user) => {
    prompts.push(user);
    return user.includes("Criterion: Planting")
      ? reply("met", "native planting suits the shaded bed")
      : reply("met", "a ramp reaches every part of the garden");
  });
  assert.deepEqual(result.criteria.map(c => [c.name, c.weight, c.status]), [
    ["Planting rationale", 60, "met"],
    ["Access route", 40, "unverified"],
  ]);
  assert.deepEqual(result.criteria[0].evidence, [
    { filename: "report.docx", location: "Section: Planting", quote: "Native planting suits the shaded bed" },
  ]);
  assert.deepEqual(result.criteria[1].evidence, []);
  assert.equal(prompts.length, 2);
  assert.ok(!prompts[1].includes("Criterion: Planting"), "each criterion is checked on its own");
});

test("a slide that mentions a drawing is not a submitted drawing", async () => {
  const deck = file("briefing.pptx", "The floor plan drawing shows the access route.", "Slide 1");
  const result = await assess(brief, [deck], async () => "STATUS: unverified");
  assert.deepEqual(statuses(result), { "design report": "missing", "floor plan drawing": "missing", "slide deck": "present" });
});

test("separate files are matched by name and type", async () => {
  const files = [report, file("floor-plan.png"), file("deck.pptx", "Summary", "Slide 1")];
  const result = await assess(brief, files, async () => "STATUS: unverified");
  assert.deepEqual(statuses(result), { "design report": "present", "floor plan drawing": "present", "slide deck": "present" });
});

test("an unnamed image or an empty file does not prove a drawing", async () => {
  const unnamed = await assess(brief, [file("IMG_01.png")], async () => "STATUS: unverified");
  assert.equal(statuses(unnamed)["floor plan drawing"], "unverified");
  const empty = { ...file("floor-plan.png"), bytes: new Uint8Array() };
  const result = await assess(brief, [empty], async () => "STATUS: unverified");
  assert.equal(statuses(result)["floor plan drawing"], "missing");
});

test("finds deliverables in prose and ignores topics and embedded content", async () => {
  const prose = "Write a short handover report about the drawings. Provide a companion slide deck summarizing the layout. The report must include a floor plan.";
  const result = await assess(prose, [], async () => "NONE");
  assert.deepEqual(statuses(result), { "handover report": "missing", "slide deck": "missing", "floor plan": "unverified" });
});

test("malformed replies and repeated failures stay unverified", async () => {
  for (const bad of ["Looks great, 9/10", "STATUS: met | partial | missing", "STATUS: met"]) {
    const result = await assess(brief, [report], async () => bad);
    assert.ok(result.criteria.every(c => c.status === "unverified" && !c.evidence.length), bad);
  }
  const many = "## Marking criteria\n" + Array.from({ length: 5 }, (_, i) => `- Aspect ${i + 1} (20%)`).join("\n") + "\n## Deliverables\n- A report";
  let calls = 0;
  const result = await assess(many, [report], async () => { calls++; throw new Error("offline"); });
  assert.equal(calls, 2);
  assert.equal(result.criteria.length, 5);
  assert.ok(result.criteria.every(c => c.status === "unverified" && /fail/.test(c.explanation)));
});

test("limits model calls and prompt size", async () => {
  const rubric = "## Marking criteria\n" + Array.from({ length: 20 }, (_, i) => `- Aspect ${i + 1} (5%)`).join("\n") + "\n## Deliverables\n- A report";
  const sizes = [];
  const result = await assess(rubric, [file("long.docx", "planting aspect ".repeat(3000))], async (system, user) => {
    sizes.push(user.length);
    return "STATUS: missing";
  });
  assert.equal(sizes.length, MAX_CRITERIA);
  assert.ok(sizes.every(size => size <= 6500));
  assert.equal(result.criteria.length, 20);
  // Only part of the file fits, so absence cannot be concluded.
  assert.ok(result.criteria.every(c => c.status === "unverified"));
});

test("text cannot fully satisfy a visual criterion", async () => {
  const result = await assess("## Marking criteria\n- Drawing clarity (100%)", [report],
    async () => reply("met", "Native planting suits the shaded bed"));
  assert.equal(result.criteria[0].status, "partial");
  assert.match(result.criteria[0].explanation, /not inspected/);
});

test("repeating the brief is not evidence", async () => {
  const rubric = "## Marking criteria\n- Explain how visitors reach the gallery (100%)";
  const result = await assess(rubric, [file("report.docx", "Explain how visitors reach the gallery")],
    async () => reply("met", "Explain how visitors reach the gallery"));
  assert.equal(result.criteria[0].status, "unverified");
});

test("model extraction accepts only wording found in the brief", async () => {
  const loose = "Your tutor rewards a clear argument.";
  const result = await assess(loose, [report], async system => system.includes("marking criterion")
    ? "CRITERION: a clear argument\nCRITERION: original research"
    : "NONE");
  assert.deepEqual(result.criteria.map(c => [c.name, c.weight]), [["a clear argument", null]]);
});

test("an empty brief invents nothing", async () => {
  assert.deepEqual(await assess("", [report], never), { criteria: [], deliverables: [] });
});

test("passage selections resolve to original slide text and supplied schedules stay inputs", async () => {
  const rubric = "Deliverables\nSubmit a dimensioned floor plan and a design rationale. Use the room schedule to allocate space.\nMarking criteria\nSpatial layout: 75%\nDrawing clarity: 25%";
  const deck = file("studio.pptx", "The workshop occupies forty square metres.", "Slide 2");
  const result = await assess(rubric, [deck], async () => JSON.stringify({ids:[1,42],status:"partial",why:"The workshop area is allocated."}));
  assert.equal(result.criteria[0].evidence[0].location, "Slide 2");
  assert.equal(result.criteria[0].evidence[0].quote, deck.passages[0].text);
  assert.ok(result.criteria[0].explanation.includes(deck.passages[0].text));
  assert.equal(result.criteria[1].status, "unverified");
  assert.deepEqual(result.deliverables.map(d => d.status), ["missing","missing"]);
});
test("an independent relevance check can reject a real but unrelated passage", async () => {
  const rubric = "Marking criteria\nVisitor access: 100%\nDeliverables\nSubmit a report.";
  const result = await assess(rubric, [report], async system =>
    system.startsWith("Independently")
      ? JSON.stringify({ ids: [], why: "The passage is about plants." })
      : JSON.stringify({ ids: [1], status: "partial", why: "There is a path." }));
  assert.equal(result.criteria[0].status, "unverified");
  assert.deepEqual(result.criteria[0].evidence, []);
});
test("an unrelated file cannot satisfy a criterion with an explicit instruction", async () => {
  const rubric = "Deliverables\nSubmit a report.\nShow latency, variance and peak load.\nMarking criteria\nLatency: 100%";
  const result = await assess(rubric,[report],async () => JSON.stringify({status:"partial",ids:[1],why:"Relevant."}));
  assert.equal(result.criteria[0].status,"unverified");
  assert.equal(result.criteria[0].evidence.length,0);
  assert.match(result.criteria[0].explanation,/peak load/);
});
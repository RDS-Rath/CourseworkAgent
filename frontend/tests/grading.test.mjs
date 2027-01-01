import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./load.mjs";

const { gradeSubmission } = await load("../src/review/grading.ts");

const rubric = `## Spatial layout (40 points)
20 points: The drawing shows a rectangle measuring 240 mm by 160 mm.
20 points: The drawing labels Workshop, Gallery, Storage and Services.

## Access (35 points)
20 points: The drawing labels South entrance and Internal door.
15 points: The rationale mentions visitor route.

## Communication (25 points)
15 points: The drawing shows a line measuring 20 mm.
10 points: The rationale contains 300 words.
`;

const bytes = text => new TextEncoder().encode(text);
const geometry = "Rectangle: 160 mm x 240 mm\nLine: 20 mm";
const labels = "Workshop\nGallery\nStorage\nServices\nSouth entrance\nInternal door";

function drawing({ shapes = geometry, text = labels, name = "plan.svg", source = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>' } = {}) {
  return { name, bytes: bytes(source), passages: [{ location: "SVG geometry", text: shapes }, { location: "SVG labels", text }] };
}

function rationale(words = 300, name = "Design rationale.md") {
  const text = "# Rationale\nThe visitor\nroute " + Array(words - 3).fill("word").join(" ");
  return { name, bytes: bytes(text), passages: [{ location: "Lines 1-3", text }] };
}

const grade = (files, source = rubric) => gradeSubmission(source, files);
const checks = result => result.criteria.flatMap(criterion => criterion.checks);

test("a complete submission earns every point with literal evidence", () => {
  const files = [drawing(), rationale()];
  const result = grade(files);
  assert.equal(result.earned, 100);
  assert.equal(result.possible, 100);
  assert.deepEqual(result.criteria.map(c => [c.name, c.earned, c.possible]),
    [["Spatial layout", 40, 40], ["Access", 35, 35], ["Communication", 25, 25]]);
  for (const check of checks(result)) {
    assert.ok(check.evidence.length, check.description);
    for (const item of check.evidence) {
      const file = files.find(f => f.name === item.filename);
      assert.ok(file.passages.some(p => p.location === item.location && p.text.includes(item.quote)));
    }
  }
});

test("missing files earn nothing", () => {
  assert.equal(grade([]).earned, 0);
  assert.equal(grade([drawing()]).earned, 75);
  assert.equal(grade([rationale()]).earned, 25);
});

test("wrong sizes, missing labels and word counts lose only their own points", () => {
  const result = grade([drawing({ shapes: "Rectangle: 240 mm x 150 mm\nLine: 200 mm", text: "Workshop\nGalleria" }), rationale(299)]);
  assert.equal(result.earned, 15);
  assert.match(checks(result)[1].reason, /Gallery, Storage, Services/);
});

test("labels are not geometry and geometry is not labels", () => {
  const result = grade([drawing({ shapes: "[No measured shapes]", text: geometry }), rationale()]);
  assert.equal(result.earned, 25);
});

test("unverifiable drawings withhold the total", () => {
  const raw = { ...drawing(), passages: [{ location: "Lines 1-1", text: geometry + "\n" + labels }] };
  const cases = [
    [raw],
    [drawing({ source: "<html><svg></svg></html>" })],
    [drawing(), drawing({ name: "other.svg" })],
    [drawing({ shapes: "Line: 20 mm\n[Transformed shapes not measured]" })],
  ];
  for (const files of cases) assert.equal(grade([...files, rationale()]).earned, null);
});

test("unsupported, overlapping or unbalanced rubrics withhold the total", () => {
  const variants = [
    rubric.replace("mentions visitor route", "explains the design well"),
    rubric.replace("labels South entrance and Internal door", "labels Workshop and Internal door"),
    rubric.replace("a line measuring 20 mm", "a rectangle measuring 160 mm by 240 mm"),
    rubric.replace("## Access (35 points)", "## Access (30 points)"),
    rubric.replace("## Access", "## Spatial layout"),
    rubric + "\nLate work: deduct 5 points.",
    rubric + "\n## Extra (10 points)\n",
  ];
  for (const source of variants) {
    const result = grade([drawing(), rationale()], source);
    assert.equal(result.earned, null, source);
    assert.match(result.explanation, /^No total is given\./);
  }
});

test("weights without checks give no grade", () => {
  assert.equal(grade([drawing()], "Layout (60 points)\nAccess (40 points)"), null);
  assert.equal(grade([drawing()], "Layout (100%)"), null);
});

test("an at-least word rule accepts longer text", () => {
  const source = rubric.replace("contains 300 words", "contains at least 300 words");
  assert.equal(grade([drawing(), rationale(320)], source).earned, 100);
  assert.equal(grade([drawing(), rationale(320)]).earned, 90);
});

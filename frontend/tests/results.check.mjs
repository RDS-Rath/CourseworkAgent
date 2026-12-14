// Offline check for the results report logic. Uses only synthetic fixtures and packages already in node_modules.
// Run from the repository root with any Node 20+:  node frontend/tests/results.check.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "package.json"));
const ts = require("typescript");
const out = join(root, "node_modules", ".cache", "results-check");
mkdirSync(out, { recursive: true });

for (const [name, ext] of [
  ["schema", "ts"],
  ["guidance", "ts"],
  ["markdown", "tsx"],
  ["DocumentReader", "tsx"],
  ["Results", "tsx"],
]) {
  const source = readFileSync(
    join(root, "src", "results", `${name}.${ext}`),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: "ES2022", module: "ESNext", jsx: "react-jsx" },
  });
  writeFileSync(
    join(out, `${name}.mjs`),
    outputText.replace(/from "\.\/(\w+)"/g, 'from "./$1.mjs"'),
  );
}
const load = (name) => import(pathToFileURL(join(out, `${name}.mjs`)).href);
const { parseRunText, parseRun } = await load("schema");
const { parseMarkdown, splitSlides, outline, RenderBlocks } =
  await load("markdown");
const { renderToStaticMarkup } = await import(
  pathToFileURL(require.resolve("react-dom/server")).href
);
const { createElement } = await import(
  pathToFileURL(require.resolve("react")).href
);
const html = (md) =>
  renderToStaticMarkup(
    createElement(RenderBlocks, { blocks: parseMarkdown(md), prefix: "t" }),
  );
const fixture = (name) => readFileSync(join(root, "fixtures", name), "utf8");

// Deck: title + two slides + generated appendix.
const doc = [
  "# Document title",
  "",
  "Intro line.",
  "",
  "## Slide 1: Context",
  "First slide text.",
  "",
  "### Speaker notes",
  "Notes stay with slide 1.",
  "",
  "## Slide 2: Evidence",
  "- point",
  "",
  "## Source references",
  "- [S1] brief line 3",
  "",
  "Brief fingerprint (SHA-256): abc",
].join("\n");
const blocks = parseMarkdown(doc);
const deck = splitSlides(blocks);
const text = (items) =>
  items.flatMap(({ block }) => (block.t === "heading" ? [block.text] : []));
assert.equal(deck.slides.length, 2);
assert.deepEqual(
  deck.slides.map((s) => s.title),
  ["Slide 1: Context", "Slide 2: Evidence"],
);
assert.deepEqual(text(deck.before), ["Document title"]);
assert.deepEqual(text(deck.after), ["Source references"]);
assert.deepEqual(text(deck.slides[0].blocks), [
  "Slide 1: Context",
  "Speaker notes",
]);
assert.deepEqual(text(deck.slides[1].blocks), ["Slide 2: Evidence"]);
assert.ok(!JSON.stringify(deck.slides).includes("Source references"));
const covered = [
  ...deck.before,
  ...deck.slides.flatMap((s) => s.blocks),
  ...deck.after,
].map((i) => i.index);
assert.deepEqual(
  covered.sort((a, b) => a - b),
  blocks.map((_, i) => i),
  "every block stays reachable",
);
assert.equal(
  splitSlides(
    parseMarkdown("# T\n## Slide 1: Only\ntext\n## Source references\n- x"),
  ),
  null,
);
const level1 = splitSlides(
  parseMarkdown(
    "# Slide 1: A\nx\n# Slide 2: B\ny\n## Source references\n- ref",
  ),
);
assert.equal(level1.slides.length, 2);
assert.deepEqual(text(level1.after), ["Source references"]);
assert.deepEqual(
  outline(blocks).map((h) => h.text),
  [
    "Document title",
    "Slide 1: Context",
    "Speaker notes",
    "Slide 2: Evidence",
    "Source references",
  ],
);

// Safe rendering: no raw HTML, links or remote content.
const rendered = html(
  "# H\n\n<script>alert(1)</script> and ![a](https://x.invalid/a.png) [b](https://x.invalid)\n\n| A | B |\n|:--|--:|\n| 1 | `2` |\n\n1. one\n   - nested\n2. two\n\n```\n<b>code</b>\n```",
);
for (const banned of ["<script", "<img", "<a ", "href=", "src="])
  assert.ok(!rendered.includes(banned), banned);
assert.match(rendered, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
assert.match(
  rendered,
  /<table>[\s\S]*<th scope="col" style="text-align:left">A<\/th>[\s\S]*<td style="text-align:right"><code>2<\/code><\/td>/,
);
assert.match(
  rendered,
  /<ol><li>one<ul><li>nested<\/li><\/ul><\/li><li>two<\/li><\/ol>/,
);
assert.match(rendered, /<h4 id="t-h0" class="md-h1">H<\/h4>/);
assert.match(rendered, /&lt;b&gt;code&lt;\/b&gt;/);

// Results data validation with synthetic fixtures.
const run = parseRunText(fixture("synthetic-results.json"));
assert.equal(run.status, "complete");
assert.equal(run.deliverables.length, 2);
assert.deepEqual(
  run.assessment.verdicts.map((v) => v.verdict),
  ["Met", "Partly met", "Cannot judge"],
);
assert.equal(parseRunText(fixture("synthetic-failed.json")).status, "failed");
for (const bad of ["malformed-marks.json", "malformed-verdict.json"])
  assert.throws(() => parseRunText(fixture(bad)), /Invalid results data/, bad);
assert.throws(() => parseRunText("not json"), /not valid JSON/);
assert.throws(() => parseRunText("[]"), /must be an object/);
assert.throws(
  () => parseRun({ status: "complete", artifacts: {} }),
  /trace must be an object/,
);
assert.throws(
  () => parseRun({ status: "nope", artifacts: {}, trace: {} }),
  /status/,
);
const dupes = JSON.parse(fixture("synthetic-results.json"));
dupes.artifacts.deliverables[1].id = dupes.artifacts.deliverables[0].id;
assert.throws(() => parseRun(dupes), /repeated ids/);
const badHash = JSON.parse(fixture("synthetic-results.json"));
badHash.artifacts.deliverables[0].sha256 = "xyz";
assert.throws(() => parseRun(badHash), /SHA-256/);
assert.throws(() => parseRunText(" ".repeat(9 * 1024 * 1024)), /too large/);

// Unresolved gaps list every criterion that is not Met, separately from the execution status.
const { gapsOf } = await load("Results");
const verdictsOf = (...verdicts) => {
  const data = JSON.parse(fixture("synthetic-results.json"));
  data.artifacts.assessment.verdicts = verdicts.map((verdict, i) => ({
    id: `C${i + 1}`,
    criterion: `Criterion ${i + 1}`,
    verdict,
    evidence: ["S1"],
    comment: "",
  }));
  data.artifacts.deliverables.forEach((d) => (d.checks = []));
  data.trace.warnings = [];
  return parseRun(data);
};
const mixed = gapsOf(verdictsOf("Met", "Not met", "Not met", "Partly met"));
assert.deepEqual(mixed, [
  "C2 Not met: Criterion 2",
  "C3 Not met: Criterion 3",
  "C4 Partly met: Criterion 4",
]);
assert.deepEqual(gapsOf(verdictsOf("Met", "Met")), []);
assert.deepEqual(gapsOf(verdictsOf("Cannot judge")), [
  "C1 Cannot judge: Criterion 1 (the evidence did not allow a judgement)",
]);
const incomplete = verdictsOf("Met");
incomplete.status = "incomplete";
assert.deepEqual(
  gapsOf(incomplete),
  [],
  "execution status is reported separately from gaps",
);
assert.ok(
  gapsOf(run).some((g) => g.startsWith("C2 Partly met:")) &&
    gapsOf(run).some((g) => g.startsWith("C3 Cannot judge:")),
);

console.log("results checks passed");

const { questions, drafts, restore } = await load("guidance");
const { Results } = await load("Results");
const guided = JSON.parse(fixture("synthetic-results.json"));
const first = guided.artifacts.deliverables[0];
first.markdown =
  "# Draft\n\nBody [S1, S2].\n\n[TO BE COMPLETED BY STUDENT: support the argument.]\n\n## Source references\n- [S1] brief line 1\nBrief fingerprint (SHA-256): " +
  "a".repeat(64);
const parsed = parseRun(guided);
const items = questions(parsed);
const ask = items.find((q) => q.document === first.id);
assert.equal(ask.prompt, "support the argument.");
const clean = drafts(parsed, {})[0];
assert.equal(clean.missing, 1);
assert.equal(clean.markdown, "# Draft\n\nBody.");
const packet = {
  version: 1,
  runId: parsed.trace.runId,
  responses: [{ ...ask, answer: "Measured evidence." }],
};
const answers = restore(JSON.stringify(packet), parsed, items);
assert.match(drafts(parsed, answers)[0].markdown, /Measured evidence\./);
assert.equal(drafts(parsed, answers)[0].missing, 0);
assert.throws(() =>
  restore(JSON.stringify({ ...packet, runId: "other" }), parsed, items),
);
assert.match(first.markdown, /TO BE COMPLETED/);
const ui = renderToStaticMarkup(
  createElement(Results, {
    route: { kind: "embedded", text: JSON.stringify(guided) },
  }),
);
assert.match(ui, /Your coursework/);
assert.match(ui, /href="#home"/);
assert.match(ui, /Open project/);
assert.match(
  renderToStaticMarkup(
    createElement((await load("Results")).Report, {
      run: parsed,
      linked: true,
      initialPath: "#review/overview",
    }),
  ),
  /Back to Home/,
);
assert.doesNotMatch(ui, /TO BE COMPLETED BY STUDENT|SHA-256|Prompt hash/);
console.log("guided answer and document checks passed");

// Long outlines must occupy one control in normal flow, never a fixed-height header.
const { DeliverableView } = await load("Results");
const renderDraft = (markdown) =>
  renderToStaticMarkup(
    createElement(DeliverableView, {
      d: { ...clean, title: "Report", markdown, citations: ["S1"] },
      chips: () => "Brief line 1",
    }),
  );
const longOutline = Array.from(
  { length: 24 },
  (_, i) =>
    "## Section " + i + " " + "a long heading ".repeat(10) + "\n\nContent",
).join("\n\n");
const reader = renderDraft("# Report\n\n" + longOutline);
assert.equal(reader.match(/>Report<\//g)?.length, 1);
assert.equal(reader.match(/<select /g)?.length, 1);
const targets = Array.from(
  reader.matchAll(/<option value="([^"]+)"/g),
  (m) => m[1],
);
assert.equal(targets.length, 24);
for (const id of targets) assert.ok(reader.includes('id="' + id + '"'));
assert.ok(reader.indexOf("</select>") < reader.indexOf('class="md"'));
assert.ok(reader.indexOf("<details>") > reader.lastIndexOf("Content"));
assert.doesNotMatch(reader, /SHA-256|Markdown source|<nav/);
assert.match(
  renderDraft("# A different heading\n\nText"),
  /A different heading/,
);
const css = readFileSync(join(root, "src", "style.css"), "utf8");
assert.doesNotMatch(css, /^nav\s*[,\{]/m);
assert.doesNotMatch(css, /\.rs-outline\s*\{[^}]*\bheight\s*:/);
console.log("long document navigation checks passed");

// Page hierarchy is independent of the route used to open a document or question.
const { Report, readPage, parentPage } = await load("Results");
const screen = (initialPath) =>
  renderToStaticMarkup(createElement(Report, { run: parsed, initialPath }));
for (const route of [
  "overview",
  "questions",
  "drafts",
  "feedback",
  "plan",
  "sources",
]) {
  const path = "#review/" + route;
  const view = screen(path);
  assert.equal(view.match(/aria-current="page"/g)?.length, 1, path);
  if (route !== "overview") assert.match(view, /Back to Overview/);
  assert.equal(parentPage(readPage(path, parsed, items.length)), "overview");
}
assert.match(screen("#review/drafts"), /Open draft/);
assert.match(screen("#review/questions"), /Reviewer feedback/);
for (const d of parsed.deliverables) {
  const path = "#review/drafts/" + d.id;
  assert.equal(
    parentPage(readPage(path, parsed, items.length)),
    "deliverables",
  );
  assert.match(screen(path), /Back to Drafts/);
}
for (const [i] of items.entries()) {
  const path = "#review/questions/" + (i + 1);
  assert.equal(parentPage(readPage(path, parsed, items.length)), "questions");
  assert.match(screen(path), /Back to Questions/);
}
assert.match(screen("#review/questions/99999"), /Reviewer feedback/);
assert.match(screen("#review/drafts/missing"), /Open draft/);
assert.match(screen("#review/unknown"), /Your drafts/);
console.log("all six sections and parent navigation passed");

const sourceData = JSON.parse(fixture("synthetic-results.json"));
const firstLabel = sourceData.trace.evidence[0].label;
sourceData.document = {
  name: "Module instructions.html",
  passages: { [firstLabel]: "A <script> example" },
};
const linked = parseRun(sourceData);
const sourceMarkup = renderToStaticMarkup(
  createElement(Report, {
    run: linked,
    initialPath: "#review/sources/" + firstLabel,
  }),
);
assert.match(sourceMarkup, /Module instructions.html/);
assert.match(sourceMarkup, /passage highlighted/);
assert.match(sourceMarkup, /A &lt;script&gt; example/);
console.log("document targeting and HTML escaping passed");

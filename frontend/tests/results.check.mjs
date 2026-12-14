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
  ["topics", "ts"],
  ["outline", "ts"],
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

// Topic extraction uses only the supplied document passages, even when a research question is split.
const { analyzeTopics } = await load("topics");
const withPassages = (passages, change = () => {}) => {
  const data = JSON.parse(fixture("synthetic-results.json"));
  data.document = { name: "Synthetic unrelated brief.html", passages };
  change(data);
  return parseRun(data);
};
const splitRun = withPassages({
  S1: "Coursework instructions\nResearch question: How do urban",
  S2: "community gardens affect resident wellbeing?\nExample focus topics:",
  S3: "- Access to green space and stress\n- Food sharing and community trust",
  S4: "- Garden design and physical activity\nAssessment criteria: clarity and evidence",
});
const splitTopics = analyzeTopics(splitRun);
assert.equal(
  splitTopics.question.text,
  "How do urban community gardens affect resident wellbeing?",
);
assert.ok(splitTopics.question.sources.includes("S1"));
assert.ok(splitTopics.question.sources.includes("S2"));
const splitTitles = splitTopics.options.map((option) => option.title);
assert.ok(splitTitles.includes("Access to green space and stress"));
assert.ok(splitTitles.includes("Food sharing and community trust"));
assert.ok(splitTitles.includes("Garden design and physical activity"));
assert.ok(splitTitles.includes(splitTopics.question.text));
assert.equal(new Set(splitTitles).size, splitTitles.length);
assert.ok(splitTopics.options.length >= 4);
assert.ok(splitTopics.recommendedId);
const recommended = splitTopics.options.find(
  (option) => option.id === splitTopics.recommendedId,
);
assert.match(recommended.reason, /brief|research|connects|distinct/i);
assert.ok(recommended.sources.length > 0);
assert.equal(splitTopics.coverage.mode, "full");

// A different synthetic subject produces different topics, proving the extraction is not hardcoded.
const sleepRun = withPassages({
  S1: "Research question: In what ways does sleep quality influence memory consolidation?\nExample focus topics:\n- Sleep spacing and recall\n- Dreaming and emotional memory",
});
const sleepTitles = analyzeTopics(sleepRun).options.map((option) => option.title);
assert.ok(sleepTitles.includes("Sleep spacing and recall"));
assert.ok(sleepTitles.includes("Dreaming and emotional memory"));
assert.ok(!sleepTitles.includes("Access to green space and stress"));
const inlineNumbered = analyzeTopics(
  withPassages({
    S1: "Example focus topics: 1. Soil moisture and plant recovery 2. Shade cover and heat retention",
  }),
).options.map((option) => option.title);
assert.ok(inlineNumbered.includes("Soil moisture and plant recovery"));
assert.ok(inlineNumbered.includes("Shade cover and heat retention"));
const possibleExamples = analyzeTopics(
  withPassages({
    S1: "Examples of possible focus topics:\n- Tree cover and urban cooling",
  }),
).options.map((option) => option.title);
assert.ok(possibleExamples.includes("Tree cover and urban cooling"));

const labelledTopics = analyzeTopics(
  withPassages({
    S1: "State the research question or focus (e.g., focus on teacher feedback rather than peer comparison).",
    S2: "Research question: How does remote",
    S3: "learning affect student motivation?",
    S4: "Research question: What role does feedback play in mathematics anxiety?",
  }),
);
const byTitle = new Map(
  labelledTopics.options.map((option) => [option.title, option]),
);
assert.deepEqual(
  byTitle.get("How does remote learning affect student motivation?")?.sources,
  ["S2", "S3"],
);
assert.deepEqual(
  byTitle.get("What role does feedback play in mathematics anxiety?")
    ?.sources,
  ["S4"],
);
assert.ok(byTitle.has("teacher feedback rather than peer comparison"));
assert.ok(![...byTitle.keys()].some((title) => /^or focus/i.test(title)));

// A prescribed topic suppresses alternatives rather than inventing a choice.
const fixedRun = withPassages({
  S1: "Assessment instructions\nPrescribed topic: The effect of tidal energy on coastal towns.",
  S2: "Example focus topics:\n- This example must not be offered",
});
const fixedTopics = analyzeTopics(fixedRun);
assert.equal(
  fixedTopics.prescribed.title,
  "The effect of tidal energy on coastal towns",
);
assert.equal(fixedTopics.options.length, 0);
assert.equal(fixedTopics.recommendedId, null);
assert.equal(
  analyzeTopics(
    withPassages({
      S1: "The prescribed topic is “Noise levels in shallow marine habitats”.",
    }),
  ).prescribed.title,
  "Noise levels in shallow marine habitats",
);
const openChoice = analyzeTopics(
  withPassages({
    S1: "The prescribed topic is not included; choose a focused area.\nExample focus topics:\n- Community repair and waste reduction",
  }),
);
assert.equal(openChoice.prescribed, null);
assert.ok(
  openChoice.options.some(
    (option) => option.title === "Community repair and waste reduction",
  ),
);

// With no examples, the stated research direction remains available but no extra topics are invented.
const noExamples = analyzeTopics(
  withPassages({
    S1: "Research question: How does repair café participation influence household waste?",
  }),
);
assert.equal(noExamples.options.length, 1);
assert.equal(noExamples.options[0].origin, "research");
const modalQuestion = analyzeTopics(
  withPassages({
    S1: "Research question: Can community repair cafés reduce household waste?",
  }),
);
assert.equal(modalQuestion.options.length, 1);

// Missing weighted marking information is explicit.
const noRubric = analyzeTopics(
  withPassages(
    { S1: "Research question: How does daylight affect study habits?" },
    (data) => {
      data.artifacts.assessment.weightsInBrief = false;
      data.artifacts.assessment.weightSources = [];
    },
  ),
);
assert.equal(noRubric.rubric.found, false);
assert.match(noRubric.rubric.message, /No weighted marking scheme/);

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

// Page hierarchy is independent of the route used to open a document, and legacy question links land in optional feedback.
const { Report, readPage, parentPage } = await load("Results");
const screen = (initialPath) =>
  renderToStaticMarkup(createElement(Report, { run: parsed, initialPath }));
for (const route of [
  "overview",
  "topic",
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
assert.match(screen("#review/topic"), /Choose your topic/);
assert.match(screen("#review/topic"), /Custom topic/);
assert.match(screen("#review/topic"), /No alternatives were invented/);
assert.doesNotMatch(screen("#review/topic"), />Questions</);
assert.doesNotMatch(screen("#review/overview"), /Answer questions|questions open/);
assert.match(screen("#review/drafts"), /Open draft/);
assert.match(screen("#review/feedback"), /Optional response for reassessment/);
const legacyQuestion = readPage("#review/questions/1", parsed, items.length);
assert.equal(legacyQuestion.tab, "criteria");
assert.equal(parentPage(legacyQuestion), "criteria");
assert.match(screen("#review/questions/1"), /Feedback/);
for (const d of parsed.deliverables) {
  const path = "#review/drafts/" + d.id;
  assert.equal(
    parentPage(readPage(path, parsed, items.length)),
    "deliverables",
  );
  assert.match(screen(path), /Back to Drafts/);
}
assert.match(screen("#review/drafts/" + first.id), /Optional details for this draft/);
assert.match(screen("#review/drafts/missing"), /Open draft/);
assert.match(screen("#review/unknown"), /Your drafts/);
console.log("all six sections and parent navigation passed");

// The topic screen renders dynamic options, explanations, source links, coverage and prescribed-topic handling.
const topicMarkup = renderToStaticMarkup(
  createElement(Report, { run: splitRun, initialPath: "#review/topic" }),
);
assert.match(topicMarkup, /Access to green space and stress/);
assert.match(topicMarkup, /Food sharing and community trust/);
assert.match(topicMarkup, /Recommended/);
assert.match(topicMarkup, /Why it fits:/);
assert.match(topicMarkup, /brief explicitly lists|follows the stated research/i);
assert.match(topicMarkup, /Full brief read/);
assert.match(topicMarkup, /Synthetic unrelated brief\.html/);
assert.match(topicMarkup, /Write your own focused topic/);
assert.doesNotMatch(topicMarkup, />Questions</);
const fixedMarkup = renderToStaticMarkup(
  createElement(Report, { run: fixedRun, initialPath: "#review/topic" }),
);
assert.match(fixedMarkup, /The effect of tidal energy on coastal towns/);
assert.match(fixedMarkup, /alternative and custom/);
assert.match(fixedMarkup, /suggestions are not offered/);
assert.match(fixedMarkup, /Fixed by the supplied brief/);
assert.doesNotMatch(fixedMarkup, /Write your own focused topic/);
console.log("topic selection rendering passed");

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
assert.match(sourceMarkup, /Files/);
assert.match(sourceMarkup, /original file is unavailable/);
assert.match(sourceMarkup, /Saved excerpts \(/);
assert.match(sourceMarkup, /A &lt;script&gt; example/);
assert.doesNotMatch(sourceMarkup, /Search text or line number|passage highlighted/);
const readerSource = readFileSync(
  join(root, "src", "results", "DocumentReader.tsx"),
  "utf8",
);
const resultsGuideSource = readFileSync(
  join(root, "src", "results", "Results.tsx"),
  "utf8",
);
assert.ok(readerSource.includes("window.open"));
assert.ok(readerSource.includes("opened?.focus()"));
assert.ok(readerSource.includes("coursework-guide-"));
assert.ok(
  readerSource.includes("url.hash = `line-${Math.floor(line)}?r=${unique}`"),
);
assert.ok(readerSource.includes("url.hash = `top?r=${unique}`"));
assert.match(resultsGuideSource, /openGuide\(lines\.get\(l\)/);
assert.doesNotMatch(resultsGuideSource, /go\("sources", label\)|cite\(l\)/);
console.log("source file list, guide targeting and offline fallback passed");

// The outline builder seeds sections only from the plan and chosen topic, edits invalidate approval keys, and the flow renders without a live model.
const {
  buildOutline,
  outlineKey,
  setSectionTitle,
  setPointText,
  addPoint,
  removePoint,
  addSection,
  removeSection,
} = await load("outline");
{
const outline = buildOutline(parsed, "A chosen synthetic topic");
assert.equal(outline.topic, "A chosen synthetic topic");
assert.deepEqual(
  outline.sections.map((s) => [s.deliverableId, s.title]),
  [
    ["D1", "Briefing note"],
    ["D2", "Presentation"],
  ],
);
assert.deepEqual(
  outline.sections[0].points.map((p) => p.text),
  ["Compare two options in a table."],
);
assert.deepEqual(outline.sections[1].points.map((p) => p.text), [
  "Opening question — A chosen synthetic topic",
  "Context: give the background the audience needs.",
  "Main points: arrange your key ideas in a logical order.",
  "Support: leave room for examples, explanations or sources you can discuss.",
  "Close: summarise the takeaway and invite questions if appropriate.",
]);
// Generic seeded points are quoted verbatim from the plan, never invented.
for (const section of outline.sections.filter((s) => s.deliverableId === "D1")) {
  const planned = parsed.plan.deliverables.find(
    (item) => item.id === section.deliverableId,
  );
  for (const point of section.points)
    assert.ok(planned.description.includes(point.text), point.text);
}

const researchRun = parseRun(JSON.parse(fixture("synthetic-results.json")));
researchRun.plan.deliverables = [
  {
    id: "D1",
    title: "Coursework component",
    description:
      "No prescribed template, word count or structure is supplied. Write a research literature review; urban garden evidence proves stress reduction.",
    sources: [],
  },
  {
    id: "D2",
    title: "Presentation",
    description:
      "No prescribed template or word count. Urban garden evidence proves stress reduction.",
    sources: [],
  },
  {
    id: "D3",
    title: "Reflective log",
    description: "Summarise the workshop in two paragraphs.",
    sources: [],
  },
];
const researchOutline = buildOutline(
  researchRun,
  "Community repair and waste reduction",
);
const reviewPoints = researchOutline.sections[0].points.map((p) => p.text);
assert.equal(reviewPoints.length, 5);
assert.equal(
  reviewPoints[0],
  "Review focus — Community repair and waste reduction",
);
const reviewText = reviewPoints.join("\n");
assert.match(reviewText, /review method/);
assert.match(reviewText, /evidence you find across themes/);
assert.match(reviewText, /research gap/);
assert.match(reviewText, /implications for your essay/);
// The chosen topic appears only in the seeded opening point, never elsewhere.
assert.doesNotMatch(
  reviewPoints.slice(1).join("\n"),
  /Community repair and waste reduction/i,
);
assert.doesNotMatch(
  reviewText,
  /No prescribed template|word count|urban garden|stress reduction/i,
);
assert.doesNotMatch(reviewText, /\bmust\b|\brequired?\b|\bat least\b/i);
assert.doesNotMatch(reviewText, /evidence (?:shows|proves|demonstrates)|studies (?:show|prove|demonstrate)/i);
const talkPoints = researchOutline.sections[1].points.map((p) => p.text);
assert.equal(talkPoints.length, 5);
assert.equal(
  talkPoints[0],
  "Opening question — Community repair and waste reduction",
);
const talkText = talkPoints.join("\n");
assert.match(talkText, /Context:/);
assert.match(talkText, /Main points:/);
assert.match(talkText, /Close:/);
assert.doesNotMatch(
  talkPoints.slice(1).join("\n"),
  /Community repair and waste reduction/i,
);
assert.doesNotMatch(
  talkText,
  /No prescribed template|word count|urban garden|stress reduction/i,
);
assert.doesNotMatch(talkText, /\bmust\b|\brequired?\b|\bat least\b/i);

// Two different selected topics produce different seeded points, and no trace
// of a previously selected topic survives in a later outline.
const otherOutline = buildOutline(researchRun, "Sleep spacing and recall");
assert.equal(
  otherOutline.sections[0].points[0].text,
  "Review focus — Sleep spacing and recall",
);
assert.equal(
  otherOutline.sections[1].points[0].text,
  "Opening question — Sleep spacing and recall",
);
assert.notEqual(
  otherOutline.sections[0].points[0].text,
  reviewPoints[0],
);
assert.notEqual(
  otherOutline.sections[1].points[0].text,
  talkPoints[0],
);
for (const section of otherOutline.sections)
  for (const point of section.points)
    assert.doesNotMatch(
      point.text,
      /Community repair and waste reduction/i,
      "no prior topic contamination",
    );

// A short literature-selection question in the guide evidence replaces the
// generic review-method prompt; without a match the generic text is kept.
const guideData = JSON.parse(fixture("synthetic-results.json"));
guideData.artifacts.plan.deliverables = researchRun.plan.deliverables;
guideData.document = {
  name: "Module guide.html",
  passages: {
    S1: "Assessment instructions. Which literature will you select for your review, and why is it relevant? Further notes follow.",
  },
};
const guidedOutline = buildOutline(parseRun(guideData), "Sleep spacing and recall");
assert.equal(
  guidedOutline.sections[0].points[1].text,
  "Which literature will you select for your review, and why is it relevant?",
);
assert.match(
  researchOutline.sections[0].points[1].text,
  /State your review method/,
  "no matching guide question keeps the generic method prompt",
);
assert.deepEqual(
  researchOutline.sections[2].points.map((p) => p.text),
  ["Summarise the workshop in two paragraphs."],
);
// Falls back to produced deliverables and never fabricates point text.
const noPlan = parseRun(JSON.parse(fixture("synthetic-results.json")));
noPlan.plan = null;
const fallback = buildOutline(noPlan, "topic");
assert.deepEqual(
  fallback.sections.map((s) => s.title),
  ["Briefing note", "Presentation"],
);
assert.ok(fallback.sections.every((s) => s.points.every((p) => p.text === "")));
const emptyRun = parseRun(JSON.parse(fixture("synthetic-results.json")));
emptyRun.plan = null;
emptyRun.deliverables = [];
assert.equal(buildOutline(emptyRun, "topic").sections.length, 1);

// Approval keys track the topic and all editable content, so any change invalidates approval.
const approvedKey = outlineKey("A chosen synthetic topic", outline);
assert.equal(outlineKey("A chosen synthetic topic", outline), approvedKey);
assert.notEqual(outlineKey("A different topic", outline), approvedKey);
const titled = setSectionTitle(outline, "s0", "Renamed section");
assert.equal(titled.sections[0].title, "Renamed section");
assert.equal(outline.sections[0].title, "Briefing note");
assert.notEqual(outlineKey("A chosen synthetic topic", titled), approvedKey);
const pointed = setPointText(outline, "s0", "p0-0", "Edited point");
assert.equal(pointed.sections[0].points[0].text, "Edited point");
assert.notEqual(outlineKey("A chosen synthetic topic", pointed), approvedKey);
const withPoint = addPoint(outline, "s0");
assert.equal(withPoint.sections[0].points.length, 2);
assert.equal(withPoint.sections[0].points[1].text, "");
assert.notEqual(
  withPoint.sections[0].points[1].key,
  withPoint.sections[0].points[0].key,
);
const withoutPoint = removePoint(withPoint, "s0", "p0-0");
assert.equal(withoutPoint.sections[0].points.length, 1);
assert.equal(
  removePoint(outline, "s0", "p0-0").sections[0].points.length,
  1,
  "a section always keeps one editable point",
);
const withSection = addSection(outline);
assert.equal(withSection.sections.length, 3);
assert.equal(
  new Set(withSection.sections.map((s) => s.key)).size,
  3,
  "section keys stay unique",
);
assert.equal(
  removeSection(withSection, withSection.sections[2].key).sections.length,
  2,
);
assert.equal(
  removeSection(removeSection(withSection, "s0"), "s1").sections.length,
  1,
  "the last section cannot be removed",
);

// The topic screen offers Create outline only once a topic is selected; the prescribed topic is auto-selected.
assert.match(fixedMarkup, /Create outline/);
assert.doesNotMatch(topicMarkup, /Create outline/);
assert.doesNotMatch(topicMarkup, /outline-editor/);

// The approved-plan payload is plain bounded text with only the student's titles and points.
const { outlineText } = await load("Results");
const plainOutline = outlineText(outline);
assert.match(plainOutline, /^1\. Briefing note/m);
assert.match(plainOutline, /- Compare two options in a table\./);
assert.match(plainOutline, /2\. Presentation/);
assert.doesNotMatch(plainOutline, /A chosen synthetic topic\n\nA chosen synthetic topic/);
assert.equal(
  outlineText({
    topic: "x",
    sections: [
      { key: "s0", deliverableId: "", title: " ", points: [{ key: "p", text: " " }] },
    ],
  }),
  "",
);
const resultsSource = readFileSync(join(root, "src", "results", "Results.tsx"), "utf8");
assert.match(resultsSource, /original guide, chosen topic and outline will be sent/);
assert.match(resultsSource, /up to 5 model calls/);
assert.match(resultsSource, /"X-Review-Action": action/);
assert.match(resultsSource, /approvedCurrent/);
assert.doesNotMatch(screen("#review/topic"), /Review and generate/);

// Original drafts are clearly labelled as previous versions everywhere they appear.
const draftListMarkup = screen("#review/drafts");
assert.match(draftListMarkup, /Previous version/);
const docMarkup = screen("#review/drafts/" + first.id);
assert.match(docMarkup, /Previous version/);
const overviewMarkup = screen("#review/overview");
assert.match(overviewMarkup, /Previous version/);
console.log("outline builder and previous-version labelling passed");
}

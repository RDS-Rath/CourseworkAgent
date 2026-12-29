import assert from "node:assert/strict";
import { posix } from "node:path";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { load } from "./load.mjs";

const { officeBytes } = await load("../src/assistant/officeDeliverables.ts");

function open(bytes) {
  return Object.fromEntries(Object.entries(unzipSync(bytes)).map(([path, data]) => [path, strFromU8(data)]));
}

/** Checks that tags nest and close, and that no bare "&" or "<" slipped into the text. */
function assertWellFormed(path, xml) {
  const stack = [];
  const rest = xml.replace(/^<\?xml[^>]*\?>/, "").replace(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/g,
    (_, closing, name, attributes, empty) => {
      if (closing) assert.equal(stack.pop(), name, `${path}: unexpected </${name}>`);
      else if (!empty) stack.push(name);
      return "";
    });
  assert.deepEqual(stack, [], `${path}: unclosed elements`);
  assert.doesNotMatch(rest, /<|&(?!(amp|lt|gt|quot|apos);)/, path);
}

/** Every part is well formed and typed, and every relationship points at a part that exists. */
function assertPackage(files) {
  const types = files["[Content_Types].xml"];
  for (const [path, xml] of Object.entries(files)) {
    assertWellFormed(path, xml);
    if (path !== "[Content_Types].xml" && !path.endsWith(".rels")) {
      assert.ok(types.includes(`PartName="/${path}"`), `no content type for ${path}`);
    }
    if (!path.endsWith(".rels")) continue;
    const base = posix.dirname(posix.dirname(path));
    const ids = [];
    for (const [, id, target] of xml.matchAll(/Id="([^"]+)" Type="[^"]+" Target="([^"]+)"/g)) {
      ids.push(id);
      const resolved = posix.normalize(posix.join(base, target));
      assert.ok(resolved in files, `${path} points at missing ${resolved}`);
    }
    assert.equal(new Set(ids).size, ids.length, `${path} repeats an id`);
  }
  for (const [, path] of types.matchAll(/PartName="\/([^"]+)"/g)) assert.ok(path in files, `typed but missing: ${path}`);
}

test("a report keeps headings, lists, bold and Unicode text", () => {
  const files = open(officeBytes("Roof garden.docx", [
    "# Roof garden rationale",
    "",
    "Café seating — 屋上庭園 🌿 for <everyone> & \"visitors\".",
    "A second line.",
    "",
    "## Access",
    "- A **shaded** bench",
    "1. Ramp first",
    "```",
    "# not a heading",
    "```",
  ].join("\r\n")));
  assertPackage(files);
  const document = files["word/document.xml"];
  assert.match(document, /w:val="Heading1".*Roof garden rationale.*w:val="Heading2".*Access/);
  assert.ok(document.includes("Café seating — 屋上庭園 🌿 for &lt;everyone&gt; &amp; &quot;visitors&quot;."));
  assert.ok(document.includes("<w:br/>"));
  assert.ok(document.includes('<w:numId w:val="1"/>'));
  assert.match(document, /<w:b\/><w:bCs\/><\/w:rPr><w:t xml:space="preserve">shaded</);
  assert.ok(document.includes(">1. Ramp first<"));
  assert.match(document, /w:val="Code".*># not a heading</);
  assert.ok(files["docProps/core.xml"].includes("<dc:title>Roof garden</dc:title>"));
});

test("a deck has one linked slide per top-level heading", () => {
  const files = open(officeBytes("Studio.PPTX", [
    "# Brief — 概要",
    "A quiet reading garden 🌿 & <shade>.",
    "",
    "# Access",
    "## Route",
    "- Level entry",
    "  - Ramp",
    "3. Test it",
    "```",
    "# not a slide",
    "```",
    "# Questions",
  ].join("\n")));
  assertPackage(files);
  const slides = Object.keys(files).filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path));
  assert.equal(slides.length, 3);
  assert.equal(files["ppt/presentation.xml"].match(/<p:sldId /g).length, 3);

  // Each slide id resolves, through the presentation relationships, to its slide in order.
  const targets = new Map([...files["ppt/_rels/presentation.xml.rels"].matchAll(/Id="(\w+)" Type="[^"]+" Target="([^"]+)"/g)].map(m => [m[1], m[2]]));
  const order = [...files["ppt/presentation.xml"].matchAll(/<p:sldId id="\d+" r:id="(\w+)"/g)].map(m => targets.get(m[1]));
  assert.deepEqual(order, ["slides/slide1.xml", "slides/slide2.xml", "slides/slide3.xml"]);

  assert.ok(files["ppt/slides/slide1.xml"].includes("Brief — 概要"));
  assert.ok(files["ppt/slides/slide1.xml"].includes("A quiet reading garden 🌿 &amp; &lt;shade&gt;."));
  const second = files["ppt/slides/slide2.xml"];
  assert.ok(second.includes('lvl="1"'));
  assert.ok(second.includes('startAt="3"'));
  assert.ok(second.includes("# not a slide"));
  assert.ok(!files["ppt/slides/slide3.xml"].includes('name="Content"'));
});

test("characters XML cannot hold are removed", () => {
  const files = open(officeBytes("notes.docx", "Before\u0000\u000B after \uD800 end"));
  assertPackage(files);
  assert.ok(files["word/document.xml"].includes("Before after \uFFFD end"));
});

test("failures say what to change", () => {
  assert.throws(() => officeBytes("notes.pdf", "Text"), /\.docx or \.pptx/);
  assert.throws(() => officeBytes("notes.docx", " \n"), /nothing to export/);
  assert.throws(() => officeBytes("notes.docx", "a".repeat(200_001)), /too long/);
  assert.throws(() => officeBytes("deck.pptx", "No heading"), /before the first slide/);
  assert.throws(() => officeBytes("deck.pptx", "---"), /no slides/);
  assert.throws(() => officeBytes("deck.pptx", "# \nText"), /no title/);
  assert.throws(() => officeBytes("deck.pptx", "# Slide\n".repeat(101)), /limit is 100/);
  assert.throws(() => officeBytes("deck.pptx", "# " + "long ".repeat(40)), /title of slide 1/);
  assert.throws(() => officeBytes("deck.pptx", "# One\nFine\n# Two\n" + "- A point to make\n".repeat(40)), /Slide 2 \("Two"\)/);
});

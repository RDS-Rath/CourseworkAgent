import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { load } from "./load.mjs";

// Node has no DOMParser. This covers the small part of the DOM the readers use, for well-formed XML.
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = text => text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (_, name) => name[0] === "#"
  ? String.fromCodePoint(Number("0" + name.slice(1))) : ENTITIES[name]);

class Node {
  constructor(name, attributes) {
    this.name = name;
    this.localName = name.split(":").pop();
    this.attributes = attributes;
    this.nodes = [];
  }
  get children() { return this.nodes.filter(node => node instanceof Node); }
  get textContent() { return this.nodes.map(node => node instanceof Node ? node.textContent : node).join(""); }
  all() { return this.children.flatMap(node => [node, ...node.all()]); }
  getElementsByTagName(name) { return this.all().filter(node => node.name === name); }
  getElementsByTagNameNS(_, name) { return this.all().filter(node => node.localName === name); }
}

globalThis.DOMParser = class {
  parseFromString(xml) {
    const root = new Node("#document", []);
    const stack = [root];
    for (const [token, closing, name, raw, empty] of xml.matchAll(/<\?[^>]*\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>|[^<]+/g)) {
      if (token.startsWith("<?")) continue;
      if (!name) stack.at(-1).nodes.push(unescape(token));
      else if (closing) stack.pop();
      else {
        const attributes = [...raw.matchAll(/([\w:.-]+)="([^"]*)"/g)]
          .map(([, key, value]) => ({ name: key, localName: key.split(":").pop(), value: unescape(value) }));
        const node = new Node(name, attributes);
        stack.at(-1).nodes.push(node);
        if (!empty) stack.push(node);
      }
    }
    root.documentElement = root.children[0];
    return root;
  }
};

const { readReviewFile, workReviewFile } = await load("../src/review/files.ts");
const { officeBytes } = await load("../src/assistant/officeDeliverables.ts");

const file = (name, content) => new File([content], name);
const zip = parts => zipSync(Object.fromEntries(Object.entries(parts).map(([path, text]) => [path, strToU8(text)])));
const texts = result => result.passages.map(passage => passage.text).join("\n");

const slide = (content, attributes = "") => `<p:sld xmlns:a="a" xmlns:p="p"${attributes}><p:cSld><p:spTree>${content}</p:spTree></p:cSld></p:sld>`;
const shape = text => `<p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
const relationships = entries => `<Relationships>${entries.map(([id, type, target]) =>
  `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`).join("")}</Relationships>`;

test("slides are numbered in display order, not by part name", async () => {
  const bytes = zip({
    "ppt/presentation.xml": '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId9"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>',
    "ppt/_rels/presentation.xml.rels": relationships([["rId2", "slide", "slides/slide1.xml"], ["rId9", "slide", "/ppt/slides/slide2.xml"]]),
    "ppt/slides/slide1.xml": slide('<p:pic/><p:graphicFrame><a:graphic><a:graphicData uri="http://x/chart"/></a:graphic></p:graphicFrame>', ' show="0"'),
    "ppt/slides/slide2.xml": slide(shape("Opening &amp; aims")),
    "ppt/slides/_rels/slide2.xml.rels": relationships([["rId1", "notesSlide", "../notesSlides/notesSlide1.xml"]]),
    "ppt/notesSlides/notesSlide1.xml": slide(shape("Say hello")),
  });
  const result = await readReviewFile(file("talk.pptx", bytes));
  assert.deepEqual(result.passages.map(passage => passage.location), ["Slide 1", "Slide 1 notes", "Slide 2"]);
  assert.equal(result.passages[0].text, "Opening & aims");
  assert.equal(result.passages[1].text, "Say hello");
  for (const expected of ["[Hidden slide]", "[No extractable text", "[Picture or media not read]", "[Chart not read]"]) {
    assert.ok(result.passages[2].text.includes(expected), expected);
  }
  assert.deepEqual(result.bytes, bytes);
});

test("a presentation with a missing slide is refused", async () => {
  const bytes = zip({ "ppt/presentation.xml": '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldId id="256" r:id="rId1"/></p:presentation>' });
  await assert.rejects(readReviewFile(file("talk.pptx", bytes)), /Slide 1 is missing/);
});

test("Work files are read back from the bytes that would be exported", async () => {
  const deck = await workReviewFile({ title: "Talk.pptx", body: "# Garden\nA short subtitle\n# Plan\n- Water use" });
  assert.deepEqual(deck.passages.map(passage => passage.location), ["Slide 1", "Slide 2"]);
  assert.match(deck.passages[1].text, /Plan\nWater use/);
  assert.ok(unzipSync(deck.bytes)["ppt/presentation.xml"]);

  const report = await workReviewFile({ title: "Report.docx", body: "# Report\n## Method\nWe measured it." });
  assert.ok(report.passages.some(passage => passage.location.endsWith("Method") && passage.text.includes("We measured it.")));
  assert.match(texts(report), /Word parts not read: footer/);

  const code = await workReviewFile({ title: "main.py", body: "print(1)\n" });
  assert.equal(strFromU8(code.bytes), "print(1)\n");
  assert.deepEqual(code.passages, [{ location: "Lines 1-1", text: "print(1)" }]);

  await assert.rejects(workReviewFile({ title: "Untitled", body: "x" }), /extension/);
});

test("an uploaded Word file keeps its original bytes", async () => {
  const bytes = officeBytes("Essay.docx", "Plain paragraph.");
  const result = await readReviewFile(file("Essay.docx", bytes));
  assert.match(texts(result), /Plain paragraph\./);
  assert.deepEqual(result.bytes, bytes);
});

test("long text is cited by line range", async () => {
  const result = await readReviewFile(file("notes.md", Array.from({ length: 90 }, (_, index) => "line " + index).join("\r\n")));
  assert.deepEqual(result.passages.map(passage => passage.location), ["Lines 1-40", "Lines 41-80", "Lines 81-90"]);
});

test("notebook cells and outputs are read, and images are flagged", async () => {
  const notebook = { cells: [
    { cell_type: "markdown", source: ["# Lab\n", "Intro"] },
    { cell_type: "code", source: "plot()", outputs: [{ output_type: "stream", text: ["done"] }, { output_type: "display_data", data: { "image/png": "AA==" } }] },
  ] };
  const result = await readReviewFile(file("lab.ipynb", JSON.stringify(notebook)));
  assert.deepEqual(result.passages.map(passage => passage.location), ["Cell 1 (markdown)", "Cell 2 (code)"]);
  assert.equal(result.passages[1].text, "plot()\nOutput:\ndone\n[Image output not read]");
});

test("unsupported, binary and empty files are refused", async () => {
  await assert.rejects(readReviewFile(file("scan.pdf", "%PDF")), /cannot be reviewed/);
  await assert.rejects(readReviewFile(file("README", "text")), /cannot be reviewed/);
  await assert.rejects(readReviewFile(file("data.txt", new Uint8Array([0xff, 0xfe, 0]))), /UTF-8/);
  await assert.rejects(readReviewFile(file("empty.txt", "\n\n")), /no readable text/);
  await assert.rejects(readReviewFile(file("broken.docx", "not a zip")));
});

test("size and entry limits apply before anything is inflated", async () => {
  const large = zipSync({ "ppt/presentation.xml": new Uint8Array(33 * 1024 * 1024) });
  await assert.rejects(readReviewFile(file("bomb.pptx", large)), /too large once expanded/);
  const many = zipSync(Object.fromEntries(Array.from({ length: 2001 }, (_, index) => ["p" + index, new Uint8Array()])));
  await assert.rejects(readReviewFile(file("many.docx", many)), /more than 2000 parts/);
  await assert.rejects(readReviewFile({ name: "huge.txt", size: 33 * 1024 * 1024, arrayBuffer: () => assert.fail("loaded") }), /32 MB/);
});

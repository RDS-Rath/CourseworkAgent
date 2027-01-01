import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {unzipSync,strFromU8} from "fflate";
import { test } from "node:test";
import { load } from "./load.mjs";

// Node has no DOMParser. This covers the DOM the SVG reader uses, for well-formed fixture XML.
class Node {
  constructor(name, attributes) {
    this.localName = name.split(":").pop();
    this.attributes = attributes;
    this.nodes = [];
  }
  get children() { return this.nodes.filter(node => node instanceof Node); }
  get textContent() { return this.nodes.map(node => node instanceof Node ? node.textContent : node).join(""); }
  getElementsByTagName(name) {
    return this.children.flatMap(node => [...(node.localName === name ? [node] : []), ...node.getElementsByTagName(name)]);
  }
}

globalThis.DOMParser = class {
  parseFromString(xml) {
    const root = new Node("#document", []);
    const stack = [root];
    for (const [token, closing, name, raw, empty] of xml.replace(/<!--[\s\S]*?-->/g,"").matchAll(/<\?[^>]*\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>|[^<]+/g)) {
      if (token.startsWith("<?")) continue;
      if (!name) stack.at(-1).nodes.push(token);
      else if (closing) stack.pop();
      else {
        const node = new Node(name, [...raw.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, key, value]) => ({ name: key, value })));
        stack.at(-1).nodes.push(node);
        if (!empty) stack.push(node);
      }
    }
    root.documentElement = root.children[0];
    return root;
  }
};

const { inspectSvg } = await load("../src/review/visual.ts");
const { readReviewFile } = await load("../src/review/files.ts");

const svg = (content, attributes = 'width="200mm" height="100mm" viewBox="0 0 400 200"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${content}</svg>`;
const inspect = (content, attributes) => inspectSvg(new TextEncoder().encode(svg(content, attributes)));
const at = (passages, location) => passages.find(passage => passage.location === location)?.text;
const all = passages => passages.map(passage => passage.text).join("\n");

test("a shell and scale bar are measured in page millimetres, apart from their labels", () => {
  const result = inspect('<rect id="shell" x="20" y="20" width="240" height="120" fill="none" stroke="black"/>'
    + '<line x1="20" y1="180" x2="120" y2="180" stroke="black"/><text x="70" y="190">5 m at 1:50</text>');
  assert.match(at(result, "Drawing page"), /200 mm by 100 mm/);
  assert.match(at(result, "Drawing geometry: rect 1 (id shell)"), /width 240 units \(120 mm on the page\), height 120 units \(60 mm on the page\)/);
  assert.match(at(result, "Drawing geometry: line 1"), /horizontal .*length 100 units \(50 mm on the page\)/);
  assert.match(at(result, "Drawing label: text 1"), /not a measurement\): "5 m at 1:50".*line 1, 5 mm on the page/);
});

test("translated groups and straight paths are measured", () => {
  const result = inspect('<g transform="translate(10, 20)"><path d="M0 0 h100 v50 H0 Z" fill="none" stroke="black"/></g>');
  assert.match(at(result, "Drawing geometry: path 1"), /segments: 4, closed.*x 10 to 110, y 20 to 70/);
});

test("captions do not stand in for geometry, and hidden content is left out", () => {
  const result = inspect('<text x="10" y="20">Floor plan 1:50, 8 m by 6 m</text>'
    + '<rect width="50" height="50" display="none"/><g visibility="hidden"><rect width="50" height="50"/></g>'
    + '<rect width="50" height="50" style="opacity:0"/><rect width="50" height="50" fill="none"/>'
    + '<rect x="900" width="50" height="50"/><defs><rect width="50" height="50"/></defs><text display="none">secret</text>');
  assert.equal(result.some(passage => passage.location.startsWith("Drawing geometry")), false);
  assert.match(all(result), /No visible drawn geometry/);
  assert.doesNotMatch(all(result), /secret/);
});

test("unsupported transforms, styles, curves and units are unverified and not measured", () => {
  for (const content of [
    '<rect width="50" height="50" transform="rotate(45)"/>',
    '<rect width="50" height="50" style="width: 5px"/>',
    '<style>rect { display: none }</style><rect width="50" height="50"/>',
    '<rect width="50%" height="50"/>',
    '<path d="M0 0 C1 1 2 2 3 3"/>',
  ]) {
    const passage = inspect(content).find(item => item.location.startsWith("Drawing geometry"));
    assert.match(passage.text, /^Unverified/, content);
    assert.doesNotMatch(passage.text, /mm on the page/, content);
  }
});

test("millimetres need a physical page size with a matching viewBox", () => {
  for (const attributes of ['viewBox="0 0 400 200"', 'width="400" height="200" viewBox="0 0 400 200"',
    'width="200mm" height="200mm" viewBox="0 0 400 200"']) {
    const result = inspect('<rect width="50" height="50"/>', attributes);
    assert.match(at(result, "Drawing page"), /not inferred/);
    assert.doesNotMatch(at(result, "Drawing geometry: rect 1"), /mm/);
  }
});

test("active, external and unreadable content is refused", () => {
  for (const content of [
    "<script>alert(1)</script>",
    '<rect onload="x()"/>',
    '<image href="https://example.invalid/a.png"/>',
    '<image href="data:image/png;base64,AA=="/>',
    '<rect fill="url(https://example.invalid/p)"/>',
    '<style>@import "a.css";</style>',
    "<foreignObject/>",
    '<set attributeName="x" to="1"/>',
  ]) assert.throws(() => inspect(content), Error, content);
  assert.throws(() => inspectSvg(new TextEncoder().encode("<!DOCTYPE svg>" + svg(""))), /entity/);
  assert.throws(() => inspectSvg(new TextEncoder().encode("<svg/>")), /namespace/);
  assert.throws(() => inspectSvg(new Uint8Array(3 * 1024 * 1024)), /2 MB/);
});

test("review reads an SVG as geometry, not as source text", async () => {
  const source = svg('<rect width="100" height="50"/>');
  const result = await readReviewFile(new File([source], "plan.svg"));
  assert.deepEqual(result.passages.map(passage => passage.location), ["Drawing page", "Drawing geometry: rect 1"]);
  assert.deepEqual(result.bytes, new TextEncoder().encode(source));
});

test("complete studio fixture grades original geometry and exports both originals",async () => {
  const {assess} = await load("../src/review/assess.ts");
  const {buildSubmission,MANIFEST_PATH} = await load("../src/review/submission.ts");
  const sample = new URL("../../examples/studio-review/complete/",import.meta.url);
  const brief = (await readFile(new URL("../../studio-floor-plan/Studio brief.html",sample),"utf8")).replace(/<[^>]+>/g,"\n");
  const key = await readFile(new URL("Assessment rubric.txt",sample),"utf8");
  const files = [];
  for (const name of ["Dimensioned floor plan.svg","Design rationale.txt"]) {
    const bytes = await readFile(new URL(name,sample));
    files.push(await readReviewFile(new File([bytes],name)));
  }
  const result = await assess(brief+"\n"+key,files,async()=>{throw Error("No model needed.")});
  assert.deepEqual(result.grade.criteria.map(c=>c.earned),[40,35,25]);
  const {bytes,draft} = await buildSubmission(files,result);
  assert.equal(draft,false);
  const zip = unzipSync(bytes);
  assert.deepEqual(Object.keys(zip).sort(),[...files.map(f=>f.name),MANIFEST_PATH].sort());
  for(const f of files) assert.deepEqual(zip[f.name],f.bytes);
  const manifest=JSON.parse(strFromU8(zip[MANIFEST_PATH]));
  assert.equal(manifest.formativeGrade.earned,100);
  assert.deepEqual(manifest.gaps,[]);
});
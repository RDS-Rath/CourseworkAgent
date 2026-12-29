// Builds Word reports and PowerPoint decks from editable text, entirely on this device.
//
// .docx: plain text. "#" to "######" headings, "-" bullets, **bold** and fenced code are styled.
// .pptx: every top-level "# Title" starts a slide; the text under it is the slide body.
//
// Errors are written for the person editing the text, so callers can show the message as it is.

import { strToU8, zipSync } from "fflate";

const MAX_CHARACTERS = 200_000;
const MAX_SLIDES = 100;

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "bullet"; level: number; text: string }
  | { kind: "number"; level: number; number: number; text: string }
  | { kind: "text"; lines: string[] }
  | { kind: "code"; text: string };

interface Slide {
  title: string;
  blocks: Block[];
}

// XML 1.0 cannot hold most control characters or unpaired surrogates, even when escaped.
function clean(value: string): string {
  return value
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "")
    .replace(/[\uD800-\uDFFF]/gu, "\uFFFD");
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function parseBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  let fence = "";
  let open: Block | undefined; // The paragraph or list item that a following line may continue.

  for (const line of body.split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
      else blocks.push({ kind: "code", text: line });
      continue;
    }
    if (marker) {
      fence = marker[1];
      open = undefined;
      continue;
    }
    if (!line.trim() || /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) {
      open = undefined;
      continue;
    }
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/.exec(line);
    if (heading) {
      const text = (heading[2] ?? "").replace(/(^|[ \t]+)#+[ \t]*$/, "").trim();
      blocks.push({ kind: "heading", level: heading[1].length, text });
      open = undefined;
      continue;
    }
    const item = /^([ \t]*)(?:[-*+]|(\d{1,3})[.)])[ \t]+(.*)$/.exec(line);
    if (item) {
      const indent = item[1].replace(/\t/g, "    ").length;
      const level = indent < 2 ? 0 : indent < 6 ? 1 : 2;
      const text = item[3].trim();
      open = item[2] === undefined
        ? { kind: "bullet", level, text }
        : { kind: "number", level, number: Number(item[2]), text };
      blocks.push(open);
      continue;
    }
    if (open?.kind === "text") open.lines.push(line.trimEnd());
    else if ((open?.kind === "bullet" || open?.kind === "number") && /^[ \t]/.test(line)) open.text += " " + line.trim();
    else {
      open = { kind: "text", lines: [line.trimEnd()] };
      blocks.push(open);
    }
  }
  return blocks;
}

// Splits "a **b** c" into runs so that bold text is bold rather than shown with asterisks.
function runs(text: string): { text: string; bold: boolean }[] {
  return text
    .split(/\*\*(?=\S)(.*?\S)\*\*/)
    .map((part, index) => ({ text: part, bold: index % 2 === 1 }))
    .filter(run => run.text);
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const NS_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const OFFICE_TYPE = "application/vnd.openxmlformats-officedocument.";

function relationships(entries: [type: string, target: string][]): string {
  const items = entries.map(([type, target], index) =>
    `<Relationship Id="rId${index + 1}" Type="${type}" Target="${target}"/>`);
  return `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join("")}</Relationships>`;
}

// Adds the parts both formats share, then zips. Every part gets an explicit content type.
function pack(title: string, main: string, parts: [path: string, type: string, xml: string][]): Uint8Array {
  const all: [string, string, string][] = [
    ...parts,
    [
      "docProps/core.xml",
      "application/vnd.openxmlformats-package.core-properties+xml",
      `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title></cp:coreProperties>`,
    ],
    [
      "docProps/app.xml",
      OFFICE_TYPE + "extended-properties+xml",
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>CourseworkAgent</Application></Properties>',
    ],
  ];
  const overrides = all.map(([path, type]) => `<Override PartName="/${path}" ContentType="${type}"/>`);
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join("")}</Types>`),
    "_rels/.rels": strToU8(relationships([
      [NS_REL + "/officeDocument", main],
      ["http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"],
      [NS_REL + "/extended-properties", "docProps/app.xml"],
    ])),
  };
  for (const [path, , xml] of all) files[path] = strToU8(xml.startsWith("<?xml") ? xml : XML + xml);
  return zipSync(files);
}

// ---- Word ----

function wordRun(text: string, bold = false): string {
  const content = text
    .split("\t")
    .map(piece => `<w:t xml:space="preserve">${escapeXml(piece)}</w:t>`)
    .join("<w:tab/>");
  return `<w:r>${bold ? "<w:rPr><w:b/><w:bCs/></w:rPr>" : ""}${content}</w:r>`;
}

function wordInline(text: string): string {
  return runs(text).map(run => wordRun(run.text, run.bold)).join("");
}

function wordParagraph(block: Block): string {
  const styled = (style: string, content: string, extra = "") =>
    `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${content}</w:p>`;
  switch (block.kind) {
    case "heading":
      return styled("Heading" + block.level, wordInline(block.text));
    case "bullet":
      return styled("ListParagraph", wordInline(block.text), `<w:numPr><w:ilvl w:val="${block.level}"/><w:numId w:val="1"/></w:numPr>`);
    case "number":
      // The written number is kept, so the report always matches the editable text.
      return styled("ListParagraph", wordInline(`${block.number}. ${block.text}`), `<w:ind w:left="${720 * (block.level + 1)}" w:hanging="360"/>`);
    case "code":
      return styled("Code", wordRun(block.text));
    case "text":
      return `<w:p>${block.lines.map(wordInline).join("<w:r><w:br/></w:r>")}</w:p>`;
  }
}

function wordStyles(): string {
  const style = (id: string, name: string, paragraph: string, run: string) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${paragraph}</w:pPr><w:rPr>${run}</w:rPr></w:style>`;
  const headings = [32, 28, 24, 22, 22, 22].map((size, index) =>
    style(
      "Heading" + (index + 1),
      "heading " + (index + 1),
      `<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${index}"/>`,
      `<w:b/><w:bCs/><w:color w:val="3B2A8C"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`,
    ));
  return `<w:styles xmlns:w="${NS_W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings.join("")}${style("ListParagraph", "List Paragraph", '<w:spacing w:after="60"/>', "")}${style("Code", "Code", '<w:spacing w:after="0"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/><w:szCs w:val="19"/>')}</w:styles>`;
}

function wordNumbering(): string {
  const levels = ["•", "◦", "▪"].map((bullet, index) =>
    `<w:lvl w:ilvl="${index}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${bullet}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (index + 1)}" w:hanging="360"/></w:pPr></w:lvl>`);
  return `<w:numbering xmlns:w="${NS_W}"><w:abstractNum w:abstractNumId="0">${levels.join("")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
}

function wordBytes(title: string, blocks: Block[]): Uint8Array {
  const word = OFFICE_TYPE + "wordprocessingml.";
  const page = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';
  return pack(title, "word/document.xml", [
    ["word/document.xml", word + "document.main+xml", `<w:document xmlns:w="${NS_W}"><w:body>${blocks.map(wordParagraph).join("")}${page}</w:body></w:document>`],
    ["word/styles.xml", word + "styles+xml", wordStyles()],
    ["word/numbering.xml", word + "numbering+xml", wordNumbering()],
    ["word/_rels/document.xml.rels", "application/vnd.openxmlformats-package.relationships+xml", relationships([
      [NS_REL + "/styles", "styles.xml"],
      [NS_REL + "/numbering", "numbering.xml"],
    ])],
  ]);
}

// ---- PowerPoint ----

function splitSlides(blocks: Block[]): Slide[] {
  const slides: Slide[] = [];
  for (const block of blocks) {
    if (block.kind === "heading" && block.level === 1) {
      const title = runs(block.text).map(run => run.text).join("");
      if (!title) throw Error(`Slide ${slides.length + 1} has no title. Add text after its "#".`);
      slides.push({ title, blocks: [] });
    } else if (slides.length) slides[slides.length - 1].blocks.push(block);
    else throw Error('There is text before the first slide. Start the deck with a "# Slide title" line.');
  }
  if (!slides.length) throw Error('There are no slides. Start each slide with a "# Slide title" line.');
  if (slides.length > MAX_SLIDES) {
    throw Error(`This deck has ${slides.length} slides. The limit is ${MAX_SLIDES}; shorten it or split it into two files.`);
  }
  return slides;
}

// East Asian characters and emoji take about twice the width of Latin letters.
function textWidth(text: string): number {
  let width = 0;
  for (const character of text) width += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFF00-\uFF60\u{1F300}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u.test(character) ? 2 : 1;
  return width;
}

// An estimate of the body height in points. PowerPoint does not shrink text when it opens a file.
function bodyHeight(blocks: Block[], size: number): number {
  let height = 0;
  for (const block of blocks) {
    const indent = block.kind === "bullet" || block.kind === "number" ? 27 * (block.level + 1) : 0;
    const perLine = Math.floor((810 - indent) / (size * 0.55));
    const lines = block.kind === "text" ? block.lines : [block.text];
    for (const line of lines) height += Math.max(1, Math.ceil(textWidth(line) / perLine)) * size * 1.2;
    height += size * 0.3;
  }
  return height;
}

function fontSize(slide: Slide, index: number): number {
  const size = [24, 20, 18, 16, 14].find(candidate => bodyHeight(slide.blocks, candidate) <= 365);
  if (size) return size;
  throw Error(`Slide ${index + 1} ("${slide.title.slice(0, 60)}") has too much text to fit. Move some of it under another "# " heading.`);
}

function slideParagraph(block: Block, size: number): string {
  const run = (text: string, bold: boolean, mono = false) =>
    `<a:r><a:rPr sz="${size * 100}"${bold ? ' b="1"' : ""}>${mono ? '<a:latin typeface="Consolas"/>' : ""}</a:rPr><a:t>${escapeXml(text.replace(/\t/g, "    "))}</a:t></a:r>`;
  const inline = (text: string, bold = false) => runs(text).map(part => run(part.text, bold || part.bold)).join("");
  const plain = (content: string) => `<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr>${content}</a:p>`;
  const listed = (level: number, bullet: string, text: string) =>
    `<a:p><a:pPr marL="${342900 * (level + 1)}" lvl="${level}" indent="-342900">${bullet}</a:pPr>${inline(text)}</a:p>`;
  switch (block.kind) {
    case "heading": return plain(inline(block.text, true));
    case "bullet": return listed(block.level, '<a:buChar char="•"/>', block.text);
    case "number": return listed(block.level, `<a:buAutoNum type="arabicPeriod" startAt="${Math.max(1, block.number)}"/>`, block.text);
    case "code": return plain(block.text ? run(block.text, false, true) : "");
    case "text": return plain(block.lines.map(line => inline(line)).join("<a:br/>"));
  }
}

const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const PRESENTATION_NS = `xmlns:a="${NS_A}" xmlns:r="${NS_REL}" xmlns:p="${NS_P}"`;

function shape(id: number, name: string, placeholder: string, paragraphs: string, box?: [number, number, number, number]): string {
  const position = box
    ? `<a:xfrm><a:off x="${box[0]}" y="${box[1]}"/><a:ext cx="${box[2]}" cy="${box[3]}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
    : "";
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${placeholder}/></p:nvPr></p:nvSpPr><p:spPr>${position}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
}

function slideXml(slide: Slide, index: number): string {
  const width = textWidth(slide.title);
  if (width > 150) throw Error(`The title of slide ${index + 1} is too long. Keep it under about 150 characters.`);
  const titleSize = width > 85 ? 2400 : 3200;
  const title = shape(2, "Title", 'type="title"', `<a:p><a:r><a:rPr sz="${titleSize}"/><a:t>${escapeXml(slide.title.replace(/\t/g, " "))}</a:t></a:r></a:p>`);
  let body = "";
  if (slide.blocks.length) {
    const size = fontSize(slide, index);
    body = shape(3, "Content", 'idx="1"', slide.blocks.map(block => slideParagraph(block, size)).join(""));
  }
  return `<p:sld ${PRESENTATION_NS}><p:cSld><p:spTree>${GROUP}${title}${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

function placeholders(positioned: boolean): string {
  return shape(2, "Title", 'type="title"', "<a:p/>", positioned ? [838200, 365125, 10515600, 1143000] : undefined)
    + shape(3, "Content", 'type="body" idx="1"', "<a:p/>", positioned ? [838200, 1676400, 10515600, 4800600] : undefined);
}

function slideMaster(): string {
  const level = (size: number, font: string, color: string) =>
    `<a:defRPr sz="${size}" kern="1200"><a:solidFill><a:schemeClr val="${color}"/></a:solidFill><a:latin typeface="+${font}-lt"/><a:ea typeface="+${font}-ea"/><a:cs typeface="+${font}-cs"/></a:defRPr>`;
  const title = `<p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:buNone/>${level(3200, "mj", "dk2")}</a:lvl1pPr></p:titleStyle>`;
  const body = [1, 2, 3].map(depth =>
    `<a:lvl${depth}pPr marL="${342900 * depth}" indent="-342900" algn="l"><a:spcBef><a:spcPct val="30000"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/>${level(2400, "mn", "tx1")}</a:lvl${depth}pPr>`);
  return `<p:sldMaster ${PRESENTATION_NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${placeholders(true)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles>${title}<p:bodyStyle>${body.join("")}</p:bodyStyle><p:otherStyle><a:lvl1pPr>${level(1800, "mn", "tx1")}</a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
}

function theme(): string {
  const colours = Object.entries({
    dk1: "000000", lt1: "FFFFFF", dk2: "2B1F66", lt2: "F2F0FA",
    accent1: "6548D0", accent2: "2F7E9E", accent3: "3C8D5A", accent4: "C27C1A", accent5: "B4477A", accent6: "6B7280",
    hlink: "1D5FBF", folHlink: "6D3FA0",
  }).map(([name, value]) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`);
  const font = (face: string) => `<a:latin typeface="${face}"/><a:ea typeface=""/><a:cs typeface=""/>`;
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = `<a:ln w="9525">${fill}</a:ln>`;
  const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
  return `<a:theme xmlns:a="${NS_A}" name="Coursework"><a:themeElements><a:clrScheme name="Coursework">${colours.join("")}</a:clrScheme><a:fontScheme name="Coursework"><a:majorFont>${font("Calibri Light")}</a:majorFont><a:minorFont>${font("Calibri")}</a:minorFont></a:fontScheme><a:fmtScheme name="Coursework"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

function deckBytes(title: string, blocks: Block[]): Uint8Array {
  const slides = splitSlides(blocks);
  const type = OFFICE_TYPE + "presentationml.";
  const rels = "application/vnd.openxmlformats-package.relationships+xml";

  // rId1 is the master; slides follow from rId2, so their ids match their position below.
  const presentationRels: [string, string][] = [
    [NS_REL + "/slideMaster", "slideMasters/slideMaster1.xml"],
    ...slides.map((_, index): [string, string] => [NS_REL + "/slide", `slides/slide${index + 1}.xml`]),
    [NS_REL + "/theme", "theme/theme1.xml"],
    [NS_REL + "/presProps", "presProps.xml"],
    [NS_REL + "/viewProps", "viewProps.xml"],
    [NS_REL + "/tableStyles", "tableStyles.xml"],
  ];
  const slideIds = slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`);

  return pack(title, "ppt/presentation.xml", [
    ["ppt/presentation.xml", type + "presentation.main+xml", `<p:presentation ${PRESENTATION_NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slideIds.join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
    ["ppt/_rels/presentation.xml.rels", rels, relationships(presentationRels)],
    ["ppt/presProps.xml", type + "presProps+xml", `<p:presentationPr ${PRESENTATION_NS}/>`],
    ["ppt/viewProps.xml", type + "viewProps+xml", `<p:viewPr ${PRESENTATION_NS}/>`],
    ["ppt/tableStyles.xml", type + "tableStyles+xml", `<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`],
    ["ppt/theme/theme1.xml", OFFICE_TYPE + "theme+xml", theme()],
    ["ppt/slideMasters/slideMaster1.xml", type + "slideMaster+xml", slideMaster()],
    ["ppt/slideMasters/_rels/slideMaster1.xml.rels", rels, relationships([
      [NS_REL + "/slideLayout", "../slideLayouts/slideLayout1.xml"],
      [NS_REL + "/theme", "../theme/theme1.xml"],
    ])],
    ["ppt/slideLayouts/slideLayout1.xml", type + "slideLayout+xml", `<p:sldLayout ${PRESENTATION_NS} type="obj" preserve="1"><p:cSld name="Title and Content"><p:spTree>${GROUP}${placeholders(false)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`],
    ["ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels, relationships([[NS_REL + "/slideMaster", "../slideMasters/slideMaster1.xml"]])],
    ...slides.flatMap((slide, index): [string, string, string][] => [
      [`ppt/slides/slide${index + 1}.xml`, type + "slide+xml", slideXml(slide, index)],
      [`ppt/slides/_rels/slide${index + 1}.xml.rels`, rels, relationships([[NS_REL + "/slideLayout", "../slideLayouts/slideLayout1.xml"]])],
    ]),
  ]);
}

/** The .docx or .pptx file for `body`, chosen by the extension of `filename`. */
export function officeBytes(filename: string, body: string): Uint8Array {
  const format = /\.(docx|pptx)$/i.exec(filename)?.[1].toLowerCase();
  if (!format) throw Error("Choose a file name ending in .docx or .pptx.");
  const text = clean(body);
  if (!text.trim()) throw Error("There is nothing to export yet. Add some text first.");
  if (text.length > MAX_CHARACTERS) {
    throw Error(`This text is too long to export (${text.length.toLocaleString("en-GB")} characters). The limit is ${MAX_CHARACTERS.toLocaleString("en-GB")}; split it into smaller files.`);
  }
  const title = clean(filename.slice(0, -5).split(/[\\/]/).pop() ?? "");
  const blocks = parseBlocks(text);
  return format === "docx" ? wordBytes(title, blocks) : deckBytes(title, blocks);
}

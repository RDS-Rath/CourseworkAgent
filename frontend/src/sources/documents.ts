import { unzipSync } from "fflate";
import { extractWord } from "./docx";

function part(xml: Uint8Array | undefined): Document {
  if (!xml) throw Error("Missing document part");
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw Error("Unreadable XML");
  return doc;
}

function elements(root: Document | Element, name: string) {
  return Array.from(root.getElementsByTagNameNS("*", name));
}

function cellText(el: Element) {
  return elements(el, "t").map(node => node.textContent ?? "").join("");
}

export async function extractDocument(filename: string, bytes: ArrayBuffer): Promise<string> {
  if (/\.pdf$/i.test(filename)) return (await import("./pdf")).extractPdf(bytes);

  const word = /\.docx$/i.test(filename);
  const skipped = new Set<string>();
  let expanded = 0;
  const files = unzipSync(new Uint8Array(bytes), { filter(entry) {
    if (word) {
      const part = /^word\/(header|footer|footnotes|endnotes)\d*\.xml$/.exec(entry.name);
      if (part) skipped.add(part[1]);
    }
    const needed = word ? entry.name === "word/document.xml" || entry.name === "word/styles.xml" :
      /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(entry.name);
    if (needed) expanded += entry.originalSize;
    if (expanded > 32 * 1024 * 1024) throw RangeError("Expanded document limit");
    return needed;
  }});
  if (word) {
    const text = extractWord(files);
    return text && skipped.size ? text + "\n[Word parts omitted: " + [...skipped].join(", ") + "]" : text;
  }
  const shared = files["xl/sharedStrings.xml"] ? elements(part(files["xl/sharedStrings.xml"]), "si").map(cellText) : [];
  const rels = elements(part(files["xl/_rels/workbook.xml.rels"]), "Relationship");
  const result: string[] = [];
  let readable = false;
  for (const sheet of elements(part(files["xl/workbook.xml"]), "sheet")) {
    const id = sheet.getAttribute("r:id") ?? sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id");
    const rel = rels.find(r => r.getAttribute("Id") === id);
    const target = rel?.getAttribute("Target") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;
    result.push("Sheet: " + sheet.getAttribute("name"));
    if (!files[path]) { result.push("[Sheet unavailable]"); continue; }
    for (const row of elements(part(files[path]), "row")) {
      const cells = elements(row, "c").map(c => {
        const raw = elements(c,"v")[0]?.textContent ?? "";
        const type = c.getAttribute("t");
        const value = type === "inlineStr" ? cellText(c) : type === "s" ? shared[Number(raw)] : raw;
        return value ? (c.getAttribute("r") ?? "") + " " + value : "";
      }).filter(Boolean);
      if (cells.length) { readable = true; result.push(cells.join(" | ")); }
    }
  }
  return readable ? result.join("\n") : "";
}
import { unzipSync } from "fflate";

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
  if (/\.pdf$/i.test(filename)) {
    const pdfjs = await import("pdfjs-dist");
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
    try {
      const pdf = await task.promise;
      const pages: string[] = [];
      let readable = false;
      let length = 0;
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const { items } = await page.getTextContent();
        const content = items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
        readable ||= Boolean(content);
        pages.push("Page " + i + "\n" + (content || "[No readable text on this page]"));
        length += pages[pages.length - 1].length;
        if (length > 1048576) throw RangeError("Text limit");
        page.cleanup();
      }
      return readable ? pages.join("\n\n") : "";
    } finally { await task.destroy(); }
  }

  const word = /\.docx$/i.test(filename);
  let expanded = 0;
  const files = unzipSync(new Uint8Array(bytes), { filter(entry) {
    const needed = word ? entry.name === "word/document.xml" :
      /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(entry.name);
    if (needed) expanded += entry.originalSize;
    if (expanded > 32 * 1024 * 1024) throw RangeError("Expanded document limit");
    return needed;
  }});
  if (word) {
    const paragraphs = elements(part(files["word/document.xml"]), "p");
    return paragraphs.map(cellText).filter(Boolean).join("\n");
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
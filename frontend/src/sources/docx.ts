// Word body text in document order. Headings carry their parent headings ("Assessment > Criteria")
// so a cited passage shows which section it came from. Table rows read "cell | cell".

const IMAGE = "[Image not read]";
const OBJECT = "[Embedded object not read]";
const STYLES_UNREADABLE = "[Word styles could not be read. Section headings may be incomplete.]";

type Levels = (styleId: string) => number | undefined;

function children(el: Element, name?: string): Element[] {
  return Array.from(el.children).filter(child => !name || child.localName === name);
}

function child(el: Element | undefined, name: string): Element | undefined {
  return el && children(el, name)[0];
}

function value(el: Element | undefined): string | undefined {
  if (!el) return undefined;
  return Array.from(el.attributes).find(a => a.localName === "val")?.value;
}

function parse(xml: Uint8Array): Document {
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw Error("Unreadable XML");
  return doc;
}

// Outline levels are 0 to 8. Level 9 is Word's explicit "body text".
function outline(properties: Element | undefined): number | undefined {
  const raw = value(child(properties, "outlineLvl"));
  return raw === undefined ? undefined : Number(raw);
}

function headingLevels(xml: Uint8Array | undefined): Levels {
  const styles = new Map<string, Element>();
  if (xml) {
    for (const style of children(parse(xml).documentElement, "style")) {
      const id = Array.from(style.attributes).find(a => a.localName === "styleId")?.value;
      if (id) styles.set(id, style);
    }
  }
  return styleId => {
    const seen = new Set<string>();
    let id: string | undefined = styleId;
    while (id && !seen.has(id)) {
      seen.add(id);
      const style: Element | undefined = styles.get(id);
      const level = outline(child(style, "pPr"));
      if (level !== undefined) return level;
      const builtIn = /^heading ?([1-9])$/i.exec((style && value(child(style, "name"))) ?? id);
      if (builtIn) return Number(builtIn[1]) - 1;
      id = style && value(child(style, "basedOn"));
    }
    return undefined;
  };
}

// Text of one paragraph. Text boxes anchored in it are returned separately as their own blocks.
function paragraph(el: Element): { text: string; boxes: Element[] } {
  let text = "";
  const boxes: Element[] = [];
  function visit(node: Element) {
    switch (node.localName) {
      case "pPr": case "rPr": case "del": case "moveFrom": case "delText": case "instrText":
        return;
      case "t": text += node.textContent ?? ""; return;
      case "tab": case "ptab": text += " "; return;
      case "br": case "cr": text += "\n"; return;
      case "noBreakHyphen": text += "-"; return;
      case "txbxContent": boxes.push(node); return;
      case "AlternateContent": {
        // Choice and Fallback hold the same content twice.
        const branch = child(node, "Choice") ?? child(node, "Fallback");
        if (branch) children(branch).forEach(visit);
        return;
      }
      case "drawing": case "pict": case "object": {
        const before = boxes.length;
        children(node).forEach(visit);
        if (boxes.length === before) text += node.localName === "object" ? OBJECT : IMAGE;
        return;
      }
      default: children(node).forEach(visit);
    }
  }
  children(el).forEach(visit);
  return { text: text.trim(), boxes };
}

export function extractWord(files: Record<string, Uint8Array>): string {
  const main = files["word/document.xml"];
  if (!main) throw Error("This is not a readable Word document: the document body is missing");
  const body = child(parse(main).documentElement, "body");
  if (!body) throw Error("This is not a readable Word document: the document body is missing");

  const lines: string[] = [];
  let levelOf: Levels;
  try {
    levelOf = headingLevels(files["word/styles.xml"]);
  } catch {
    levelOf = headingLevels(undefined);
    lines.push(STYLES_UNREADABLE);
  }

  const sections: string[] = [];
  let readable = false;

  function note(text: string) {
    if (text.split(IMAGE).join("").split(OBJECT).join("").trim()) readable = true;
  }

  // Walks block content. Wrappers such as content controls and tracked insertions are transparent.
  function blocks(container: Element, out: string[], inTable: boolean) {
    for (const node of children(container)) {
      switch (node.localName) {
        case "p": {
          const { text, boxes } = paragraph(node);
          if (text) {
            note(text);
            const properties = child(node, "pPr");
            const style = value(child(properties, "pStyle"));
            const level = outline(properties) ?? (style ? levelOf(style) : undefined);
            if (!inTable && level !== undefined && level >= 0 && level < 9) {
              sections.length = level;
              sections[level] = text.replace(/\s+/g, " ");
              out.push("Section: " + sections.filter(Boolean).join(" > "));
            } else out.push(text);
          }
          for (const box of boxes) blocks(box, out, inTable);
          break;
        }
        case "tbl": table(node, out); break;
        case "altChunk": out.push(OBJECT); break;
        case "AlternateContent": {
          const branch = child(node, "Choice") ?? child(node, "Fallback");
          if (branch) blocks(branch, out, inTable);
          break;
        }
        case "del": case "moveFrom": case "sdtPr": case "tcPr": break;
        default: blocks(node, out, inTable);
      }
    }
  }

  // Rows and cells may themselves be wrapped in content controls or tracked insertions.
  function parts(el: Element, name: string): Element[] {
    return children(el).flatMap(node => {
      if (node.localName === name) return [node];
      return ["sdt", "sdtContent", "customXml", "ins", "moveTo"].includes(node.localName) ? parts(node, name) : [];
    });
  }

  function table(el: Element, out: string[]) {
    for (const row of parts(el, "tr")) {
      if (child(child(row, "trPr"), "del")) continue;
      const cells = parts(row, "tc").map(cell => {
        const content: string[] = [];
        blocks(cell, content, true);
        return content.join(" ").replace(/\s+/g, " ").trim();
      });
      if (cells.some(Boolean)) out.push(cells.join(" | "));
    }
  }

  blocks(body, lines, false);
  // Placeholders alone are not readable text; report the file as empty.
  return readable ? lines.join("\n") : "";
}

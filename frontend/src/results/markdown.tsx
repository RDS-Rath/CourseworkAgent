import type { ReactNode } from "react";

export type Align = "" | "left" | "center" | "right";
export type ListItem = { text: string; sub: Block | null };
export type Block =
  | { t: "heading"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "code"; lang: string; text: string }
  | { t: "list"; ordered: boolean; items: ListItem[] }
  | { t: "quote"; blocks: Block[] }
  | { t: "table"; head: string[]; rows: string[][]; align: Align[] }
  | { t: "hr" };

const MAX_BLOCKS = 5000;
const MAX_ROWS = 500;
const MAX_COLUMNS = 20;
const MAX_QUOTE_DEPTH = 4;
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s{0,3}(```|~~~)\s*([\w+-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>/;
const SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  return row
    .split(/(?<!\\)\|/)
    .slice(0, MAX_COLUMNS)
    .map((cell) => cell.replace(/\\\|/g, "|").trim());
}

function isTableStart(lines: string[], i: number): boolean {
  return (
    lines[i].includes("|") &&
    i + 1 < lines.length &&
    lines[i + 1].includes("-") &&
    SEPARATOR.test(lines[i + 1]) &&
    splitRow(lines[i]).length === splitRow(lines[i + 1]).length
  );
}

function startsBlock(lines: string[], i: number): boolean {
  const line = lines[i];
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    RULE.test(line) ||
    QUOTE.test(line) ||
    LIST.test(line) ||
    isTableStart(lines, i)
  );
}

function readList(
  lines: string[],
  start: number,
  baseIndent: number,
): { block: Block; next: number } {
  const first = LIST.exec(lines[start]) as RegExpExecArray;
  const ordered = /\d/.test(first[2]);
  const items: ListItem[] = [];
  let i = start;
  while (i < lines.length) {
    const m = LIST.exec(lines[i]);
    if (!m) break;
    const indent = m[1].replace(/\t/g, "    ").length;
    if (indent < baseIndent) break;
    if (indent > baseIndent) {
      if (!items.length) break;
      const nested = readList(lines, i, indent);
      items[items.length - 1].sub = nested.block;
      i = nested.next;
      continue;
    }
    if (/\d/.test(m[2]) !== ordered) break;
    let text = m[3];
    i++;
    while (i < lines.length && lines[i].trim() && !LIST.test(lines[i]) && /^\s{2,}\S/.test(lines[i])) {
      text += " " + lines[i].trim();
      i++;
    }
    items.push({ text, sub: null });
  }
  return { block: { t: "list", ordered, items }, next: i };
}

export function parseMarkdown(source: string, depth = 0): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length && blocks.length < MAX_BLOCKS) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      blocks.push({ t: "code", lang: fence[2], text: body.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ t: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ t: "hr" });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
      blocks.push({
        t: "quote",
        blocks: depth < MAX_QUOTE_DEPTH ? parseMarkdown(inner.join("\n"), depth + 1) : [{ t: "p", text: inner.join(" ") }],
      });
      continue;
    }
    if (isTableStart(lines, i)) {
      const head = splitRow(lines[i]);
      const align = splitRow(lines[i + 1]).map((cell): Align => {
        const left = cell.startsWith(":");
        const right = cell.endsWith(":");
        return left && right ? "center" : right ? "right" : left ? "left" : "";
      });
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|") && rows.length < MAX_ROWS)
        rows.push(splitRow(lines[i++]));
      blocks.push({ t: "table", head, rows, align });
      continue;
    }
    if (LIST.test(line)) {
      const indent = (LIST.exec(line) as RegExpExecArray)[1].replace(/\t/g, "    ").length;
      const list = readList(lines, i, indent);
      blocks.push(list.block);
      i = list.next;
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i].trim() && (paragraph.length === 0 || !startsBlock(lines, i)))
      paragraph.push(lines[i++].trim());
    blocks.push({ t: "p", text: paragraph.join(" ") });
  }
  return blocks;
}

const INLINE = new RegExp(
  [
    "`([^`]+)`",
    "\\*\\*([^*]+)\\*\\*",
    "__([^_]+)__",
    "!\\[([^\\]]*)\\]\\(([^)\\s]*)[^)]*\\)",
    "\\[([^\\]]+)\\]\\(([^)\\s]*)[^)]*\\)",
    "\\*([^*\\s][^*]*)\\*",
    "(?<![\\w])_([^_\\s][^_]*)_(?![\\w])",
  ].join("|"),
  "g",
);

export function renderInline(text: string, key: string, depth = 0): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${key}-${n++}`;
    const nested = (value: string) => (depth < 2 ? renderInline(value, k, depth + 1) : value);
    if (m[1] !== undefined) out.push(<code key={k}>{m[1]}</code>);
    else if (m[2] !== undefined || m[3] !== undefined) out.push(<strong key={k}>{nested((m[2] ?? m[3]) as string)}</strong>);
    else if (m[4] !== undefined) out.push(<span key={k} className="md-image">[image: {m[4] || "no description"}]</span>);
    else if (m[6] !== undefined)
      out.push(
        <span key={k} className="md-link">
          {nested(m[6])}
          {m[7] ? <small className="md-url"> ({m[7].slice(0, 80)})</small> : null}
        </span>,
      );
    else if (m[8] !== undefined || m[9] !== undefined) out.push(<em key={k}>{nested((m[8] ?? m[9]) as string)}</em>);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function plainText(text: string): string {
  return text.replace(/[`*_]|\[([^\]]*)\]\([^)]*\)/g, (_m, label?: string) => label ?? "");
}

export function headingId(prefix: string, index: number): string {
  return `${prefix}-h${index}`;
}

export function RenderBlocks({
  blocks,
  prefix,
  offset = 0,
}: {
  blocks: Block[];
  prefix: string;
  offset?: number;
}) {
  return <>{blocks.map((block, i) => renderBlock(block, `${prefix}-${offset + i}`, headingId(prefix, offset + i)))}</>;
}

function renderBlock(block: Block, key: string, id: string): ReactNode {
  switch (block.t) {
    case "heading": {
      const Tag = `h${Math.min(6, block.level + 3)}` as "h4" | "h5" | "h6";
      return (
        <Tag key={key} id={id} className={`md-h${block.level}`}>
          {renderInline(block.text, key)}
        </Tag>
      );
    }
    case "p":
      return <p key={key}>{renderInline(block.text, key)}</p>;
    case "code":
      return (
        <pre key={key} className="md-code" tabIndex={0}>
          <code>{block.text}</code>
        </pre>
      );
    case "hr":
      return <hr key={key} />;
    case "quote":
      return (
        <blockquote key={key}>
          <RenderBlocks blocks={block.blocks} prefix={key} />
        </blockquote>
      );
    case "list":
      return renderList(block, key);
    case "table":
      return (
        <div key={key} className="md-table" role="region" aria-label="Table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {block.head.map((cell, c) => (
                  <th key={c} scope="col" style={block.align[c] ? { textAlign: block.align[c] as "left" } : undefined}>
                    {renderInline(cell, `${key}-h${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {block.head.map((_h, c) => (
                    <td key={c} style={block.align[c] ? { textAlign: block.align[c] as "left" } : undefined}>
                      {renderInline(row[c] ?? "", `${key}-${r}-${c}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

function renderList(block: Extract<Block, { t: "list" }>, key: string): ReactNode {
  const Tag = block.ordered ? "ol" : "ul";
  return (
    <Tag key={key}>
      {block.items.map((item, i) => (
        <li key={i}>
          {renderInline(item.text, `${key}-${i}`)}
          {item.sub && item.sub.t === "list" ? renderList(item.sub, `${key}-${i}s`) : null}
        </li>
      ))}
    </Tag>
  );
}

export type Indexed = { block: Block; index: number };
export type Slide = { title: string; blocks: Indexed[] };
export type Deck = { slides: Slide[]; before: Indexed[]; after: Indexed[] };

const SLIDE_HEADING = /^slide\s*\d+\b/i;
const APPENDIX_HEADING = /^source references$/i;

/**
 * Split a document into real slide sections plus the material around them. A slide runs from its heading to the
 * next heading of the same or a higher level (or the generated "Source references" appendix). Everything else, such
 * as a title before the slides or an appendix after them, stays available in `before` and `after`.
 */
export function splitSlides(blocks: Block[]): Deck | null {
  const headingText = (b: Block) => (b.t === "heading" ? plainText(b.text).trim() : "");
  const isSlide = (b: Block) => b.t === "heading" && SLIDE_HEADING.test(headingText(b));
  const levels = blocks.flatMap((b) => (b.t === "heading" && isSlide(b) ? [b.level] : []));
  if (levels.length < 2) return null;
  const top = Math.min(...levels);
  const cuts = blocks.flatMap((b, i) =>
    b.t === "heading" && (b.level <= top || APPENDIX_HEADING.test(headingText(b))) ? [i] : [],
  );
  const indexed = (from: number, to: number): Indexed[] =>
    blocks.slice(from, to).map((block, k) => ({ block, index: from + k }));
  const deck: Deck = { slides: [], before: indexed(0, cuts[0]), after: [] };
  cuts.forEach((start, n) => {
    const section = indexed(start, n + 1 < cuts.length ? cuts[n + 1] : blocks.length);
    if (isSlide(blocks[start])) deck.slides.push({ title: headingText(blocks[start]), blocks: section });
    else (deck.slides.length ? deck.after : deck.before).push(...section);
  });
  return deck.slides.length >= 2 ? deck : null;
}

export function outline(blocks: Block[]): { index: number; level: number; text: string }[] {
  return blocks
    .map((b, index) => ({ b, index }))
    .filter(({ b }) => b.t === "heading" && b.level <= 3)
    .map(({ b, index }) => ({
      index,
      level: (b as Extract<Block, { t: "heading" }>).level,
      text: plainText((b as Extract<Block, { t: "heading" }>).text),
    }));
}

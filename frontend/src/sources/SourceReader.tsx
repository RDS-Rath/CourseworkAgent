import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ChevronDown, ChevronUp, FileText, Search, X } from "lucide-react";
import documentSheet from "./SourceDocument.css?url&no-inline";
import "./SourceReader.css";

interface SourceReaderProps {
  filename: string;
  content: string;
  query?: string;
  occurrence?: number;
  onClose: () => void;
}

const XHTML = "http://www.w3.org/1999/xhtml";
const words = (list: string) => new Set(list.split(" "));
const KEEP = words(
  "h1 h2 h3 h4 h5 h6 p ul ol li dl dt dd table caption thead tbody tfoot tr th td pre blockquote hr br " +
    "b strong i em u s sub sup code kbd small abbr cite q del ins div",
);
const BLOCK = words(
  "address article aside center details fieldset figcaption figure footer header main nav section summary",
);
const DROP = words(
  "script style template noscript iframe frame frameset object embed applet svg math head title meta link base " +
    "input button select option optgroup datalist textarea audio video canvas img picture source track map area dialog",
);

const INLINE = words("b strong i em u s sub sup code kbd small abbr cite q del ins");
const MAX_CHARS = 2_000_000;
const MAX_NODES = 100_000;
const MAX_DEPTH = 64;
const MAX_MATCHES = 1000;
const SEARCH_DELAY = 150;
const SPACES = /[\u0000-\u0020\u00a0]+/;

interface SourceModel {
  body: DocumentFragment | null;
  truncated: boolean;
}

interface SearchIndex {
  text: string;
  map: Uint32Array;
  nodes: { node: Text; start: number }[];
}

function sanitize(source: Node, out: Node, doc: Document): boolean {
  const stack: [Node, Node, number][] = [];
  const push = (from: Node, to: Node, depth: number) => {
    for (let child = from.lastChild; child; child = child.previousSibling) stack.push([child, to, depth]);
  };
  push(source, out, 0);
  let seen = 0;
  while (stack.length) {
    const [node, parent, depth] = stack.pop()!;
    if (++seen > MAX_NODES) return true;
    if (node.nodeType === Node.TEXT_NODE) {
      const data = (node as Text).data;
      const last = parent.lastChild;
      if (!data) continue;
      if (last?.nodeType === Node.TEXT_NODE) (last as Text).appendData(data);
      else parent.appendChild(doc.createTextNode(data));
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const element = node as Element;
    const tag = element.localName;
    if (element.namespaceURI !== XHTML || DROP.has(tag)) continue;
    const name = KEEP.has(tag) ? tag : BLOCK.has(tag) ? "div" : "";
    let target = parent;
    if (name && depth < MAX_DEPTH) {
      target = doc.createElement(name);
      if (tag === "td" || tag === "th") {
        for (const attr of ["colspan", "rowspan"]) {
          const value = element.getAttribute(attr) ?? "";
          if (/^\d{1,3}$/.test(value)) (target as Element).setAttribute(attr, value);
        }
      }
      parent.appendChild(target);
    }
    if (name !== "br" && name !== "hr") push(element, target, target === parent ? depth : depth + 1);
  }
  return false;
}

function toModel(filename: string, content: string): SourceModel {
  let truncated = content.length > MAX_CHARS;
  const text = truncated ? content.slice(0, MAX_CHARS) : content;
  const template = document.createElement("template");
  const doc = template.content.ownerDocument;
  const body = doc.createDocumentFragment();
  if (/\.html?$/i.test(filename)) {
    template.innerHTML = text;
    truncated = sanitize(template.content, body, doc) || truncated;
  } else {
    const pre = doc.createElement("pre");
    pre.className = "text";
    pre.textContent = text;
    body.append(pre);
  }
  return { body: body.textContent?.trim() ? body : null, truncated };
}

function toPage(): string {
  const sheet = new URL(documentSheet, document.baseURI).href.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const csp = `default-src 'none'; style-src ${sheet}; base-uri 'none'; form-action 'none'`;
  return (
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<link rel="stylesheet" href="${sheet}"></head><body></body></html>`
  );
}

function buildIndex(root: HTMLElement | DocumentFragment): SearchIndex {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const nodes: SearchIndex["nodes"] = [];
  const owners: (Node | null)[] = [];
  const breaks: boolean[] = [];
  let total = 0;
  let broken = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType !== Node.TEXT_NODE) {
      const tag = (node as Element).localName;
      if (tag === "br" || tag === "hr") broken = true;
      continue;
    }
    let owner = node.parentNode;
    while (owner && owner !== root && INLINE.has((owner as Element).localName)) owner = owner.parentNode;
    nodes.push({ node: node as Text, start: total });
    owners.push(owner);
    breaks.push(broken);
    broken = false;
    total += (node as Text).length;
  }
  const chars = new Uint16Array(total + nodes.length);
  const map = new Uint32Array(total + nodes.length);
  let length = 0;
  let space = true;
  nodes.forEach(({ node, start }, n) => {
    if (!space && (breaks[n] || owners[n] !== owners[n - 1])) {
      chars[length] = 32;
      map[length++] = start;
      space = true;
    }
    const data = node.data;
    for (let i = 0; i < data.length; i += 1) {
      const code = data.charCodeAt(i);
      const blank = code <= 32 || code === 160;
      if (blank && space) continue;
      chars[length] = blank ? 32 : code;
      map[length++] = start + i;
      space = blank;
    }
  });
  return { text: new TextDecoder("utf-16le").decode(chars.subarray(0, length)), map: map.subarray(0, length), nodes };
}

// Use the exact same inert nodes and word boundaries as the reader's search.
export function sourceLines(filename: string, content: string): string {
  if (!/\.html?$/i.test(filename)) return content;
  const { body } = toModel(filename, content);
  if (!body) return "";
  for (const node of body.querySelectorAll("h1,h2,h3,h4,h5,h6,p,div,br,li,tr,td,th,section")) {
    node.before("\n");
    node.after("\n");
  }
  return body.textContent ?? "";
}

export function visibleSourceText(filename: string, content: string): string {
  if (!/\.html?$/i.test(filename)) return content;
  const { body } = toModel(filename, content);
  return body ? buildIndex(body).text.trim() : "";
}

function markMatches(index: SearchIndex, query: string) {
  const needle = query.split(SPACES).filter(Boolean).join(" ");
  const { text, map, nodes } = index;
  const found: [number, number][] = [];
  let more = false;
  if (needle) {
    const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      if (found.length === MAX_MATCHES) {
        more = true;
        break;
      }
      found.push([map[match.index], map[match.index + match[0].length - 1] + 1]);
    }
  }
  const saved = new Map<Text, string>();
  const extra: Text[] = [];
  const hits: HTMLElement[][] = [];
  let last = nodes.length - 1;
  for (let m = found.length - 1; m >= 0; m -= 1) {
    const [from, to] = found[m];
    const marks: HTMLElement[] = [];
    while (last > 0 && nodes[last].start >= to) last -= 1;
    for (let i = last; i >= 0; i -= 1) {
      const { node, start } = nodes[i];
      const a = Math.max(from - start, 0);
      const b = Math.min(to - start, node.length);
      if (a >= b) {
        if (start <= from) break;
        continue;
      }
      if (!saved.has(node)) saved.set(node, node.data);
      if (b < node.length) extra.push(node.splitText(b));
      const piece = a > 0 ? node.splitText(a) : node;
      const mark = node.ownerDocument.createElement("mark");
      piece.replaceWith(mark);
      mark.append(piece);
      marks.unshift(mark);
    }
    hits.unshift(marks);
  }
  const undo = () => {
    for (const marks of hits) {
      for (const mark of marks) {
        const piece = mark.firstChild as Text;
        if (saved.has(piece)) mark.replaceWith(piece);
        else mark.remove();
      }
    }
    extra.forEach((node) => node.remove());
    saved.forEach((data, node) => {
      node.data = data;
    });
  };
  return { hits, more, undo };
}

export default function SourceReader({ filename, content, query, occurrence, onClose }: SourceReaderProps) {
  const hostRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const index = useRef<SearchIndex | null>(null);
  const hits = useRef<HTMLElement[][]>([]);
  const shown = useRef<HTMLElement[]>([]);
  const [search, setSearch] = useState(query ?? "");
  const [term, setTerm] = useState(search);
  const [loaded, setLoaded] = useState(0);
  const [count, setCount] = useState(0);
  const [more, setMore] = useState(false);
  const [current, setCurrent] = useState(0);

  const model = useMemo(() => toModel(filename, content), [filename, content]);
  const page = useMemo(toPage, []);
  const searching = term.trim() !== "";

  const show = (index: number) => {
    const marks = hits.current[index] ?? [];
    shown.current.forEach((mark) => mark.classList.remove("current"));
    void marks[0]?.offsetWidth;
    marks.forEach((mark) => mark.classList.add("current"));
    marks[0]?.scrollIntoView({ block: "center" });
    shown.current = marks;
    setCurrent(index);
  };

  const cited = () =>
    term === (query ?? "") && Number.isInteger(occurrence)
      ? Math.min(Math.max(occurrence!, 0), Math.max(hits.current.length - 1, 0))
      : 0;

  const step = (delta: number) => {
    if (count) show((current + delta + count) % count);
  };

  const focusSearch = (event: { key: string; ctrlKey: boolean; metaKey: boolean; preventDefault(): void }) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
    event.preventDefault();
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  useEffect(() => {
    setSearch(query ?? "");
    setTerm(query ?? "");
  }, [query, filename, content]);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(search), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    index.current = null;
    if (!loaded || !doc?.body || !model.body) return;
    doc.body.replaceChildren(doc.importNode(model.body, true));
    doc.defaultView?.scrollTo(0, 0);
    index.current = buildIndex(doc.body);
  }, [loaded, model]);

  useEffect(() => {
    if (!index.current) {
      setCount(0);
      return;
    }
    const found = markMatches(index.current, term);
    hits.current = found.hits;
    setCount(found.hits.length);
    setMore(found.more);
    show(cited());
    const clear = term && term === query ? window.setTimeout(() => {
      setSearch((value) => value === term ? "" : value);
      setTerm((value) => value === term ? "" : value);
    }, 3000) : undefined;
    return () => {
      window.clearTimeout(clear);
      found.undo();
      hits.current = [];
      shown.current = [];
    };
  }, [loaded, model, term]);

  useEffect(() => {
    if (hits.current.length) show(cited());
  }, [occurrence]);

  useEffect(() => {
    const host = hostRef.current;
    const doc = frameRef.current?.contentDocument;
    if (!loaded || !host || !doc) return;
    const sync = () => {
      const style = getComputedStyle(host);
      const root = doc.documentElement.style;
      root.setProperty("--fg", style.getPropertyValue("--sr-fg"));
      root.setProperty("--accent", style.getPropertyValue("--sr-accent"));
      root.setProperty("color-scheme", style.colorScheme);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true });
    observer.observe(document.body, { attributes: true });
    const media = matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", sync);
    doc.addEventListener("keydown", focusSearch);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", sync);
      doc.removeEventListener("keydown", focusSearch);
    };
  }, [loaded]);

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape" && search) {
      event.preventDefault();
      setSearch("");
    }
  };

  const status = !searching ? "" : count ? `${current + 1} of ${count}${more ? "+" : ""}` : "No results";

  return (
    <section className="source-reader" ref={hostRef} aria-label={`Source ${filename}`} onKeyDown={focusSearch}>
      <header className="sr-bar">
        <FileText size={15} strokeWidth={1.8} className="sr-icon" aria-hidden="true" />
        <h2 className="sr-name" title={filename}>
          {filename}
        </h2>
        {model.truncated && <span className="sr-count">Preview truncated</span>}
        <div className="sr-search" role="search">
          <Search size={13} strokeWidth={2} className="sr-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={search}
            placeholder="Find in source"
            aria-label="Find in source"
            spellCheck={false}
            disabled={!model.body}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={onSearchKeyDown}
          />
          <span className={`sr-count${searching && !count ? " is-none" : ""}`} role="status" aria-live="polite">
            {status}
          </span>
          <button
            type="button"
            className="sr-btn"
            aria-label="Previous match"
            title="Previous match (Shift+Enter)"
            disabled={!count}
            onClick={() => step(-1)}
          >
            <ChevronUp size={15} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sr-btn"
            aria-label="Next match"
            title="Next match (Enter)"
            disabled={!count}
            onClick={() => step(1)}
          >
            <ChevronDown size={15} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
        <button type="button" className="sr-btn" aria-label="Close source" title="Close source" onClick={onClose}>
          <X size={16} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </header>
      {model.body ? (
        <iframe
          ref={frameRef}
          className="sr-frame"
          title={`Contents of ${filename}`}
          sandbox="allow-same-origin"
          referrerPolicy="no-referrer"
          srcDoc={page}
          onLoad={() => setLoaded((n) => n + 1)}
        />
      ) : (
        <p className="sr-empty">This source has no readable text.</p>
      )}
    </section>
  );
}

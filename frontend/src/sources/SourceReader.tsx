import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ChevronDown, ChevronUp, FileText, Search, X } from "lucide-react";
import documentSheet from "./SourceDocument.css?url&no-inline";
import "./SourceReader.css";

interface SourceReaderProps {
  filename: string;
  content: string;
  query?: string;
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

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.nodeValue ?? "");
  if (!(node instanceof Element)) return "";
  const tag = node.localName;
  if (node.namespaceURI !== XHTML || DROP.has(tag)) return "";
  const name = KEEP.has(tag) ? tag : BLOCK.has(tag) ? "div" : "";
  if (name === "br" || name === "hr") return `<${name}>`;
  const inner = Array.from(node.childNodes, renderNode).join("");
  if (!name) return inner;
  let spans = "";
  if (tag === "td" || tag === "th") {
    for (const attr of ["colspan", "rowspan"]) {
      const value = node.getAttribute(attr) ?? "";
      if (/^\d{1,3}$/.test(value)) spans += ` ${attr}="${value}"`;
    }
  }
  return `<${name}${spans}>${inner}</${name}>`;
}

function toSafeHtml(filename: string, content: string): string {
  if (!/\.html?$/i.test(filename)) {
    return content.trim() ? `<pre class="text">\n${escapeHtml(content)}</pre>` : "";
  }
  const parsed = new DOMParser().parseFromString(content, "text/html");
  const html = renderNode(parsed.body);
  return html.replace(/<[^>]*>/g, "").trim() ? html : "";
}

function toPage(body: string): string {
  const sheet = escapeHtml(new URL(documentSheet, document.baseURI).href);
  const csp = `default-src 'none'; style-src ${sheet}; base-uri 'none'; form-action 'none'`;
  return (
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<link rel="stylesheet" href="${sheet}"></head><body>${body}</body></html>`
  );
}

function markMatches(doc: Document, query: string): HTMLElement[][] {
  const pattern = query
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  if (!pattern) return [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number }[] = [];
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node: node as Text, start: text.length });
    text += (node as Text).data;
  }
  const matches = [...text.matchAll(new RegExp(pattern, "gi"))].reverse();
  let last = nodes.length - 1;
  return matches
    .map((match) => {
      const from = match.index;
      const to = from + match[0].length;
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
        if (b < node.length) node.splitText(b);
        const piece = a > 0 ? node.splitText(a) : node;
        const mark = doc.createElement("mark");
        piece.replaceWith(mark);
        mark.append(piece);
        marks.unshift(mark);
      }
      return marks;
    })
    .reverse();
}

export default function SourceReader({ filename, content, query, onClose }: SourceReaderProps) {
  const hostRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hits = useRef<HTMLElement[][]>([]);
  const [search, setSearch] = useState(query ?? "");
  const [loaded, setLoaded] = useState(0);
  const [count, setCount] = useState(0);
  const [current, setCurrent] = useState(0);

  const body = useMemo(() => toSafeHtml(filename, content), [filename, content]);
  const page = useMemo(() => toPage(body), [body]);
  const searching = search.trim() !== "";

  const show = (index: number) => {
    const marks = hits.current[index] ?? [];
    hits.current.flat().forEach((mark) => mark.classList.remove("current"));
    void marks[0]?.offsetWidth;
    marks.forEach((mark) => mark.classList.add("current"));
    marks[0]?.scrollIntoView({ block: "center" });
    setCurrent(index);
  };

  const step = (delta: number) => {
    if (count) show((current + delta + count) % count);
  };

  const focusSearch = (event: { key: string; ctrlKey: boolean; metaKey: boolean; preventDefault(): void }) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
    event.preventDefault();
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  useEffect(() => setSearch(query ?? ""), [query, filename, content]);

  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    if (!loaded || !doc?.body) return;
    hits.current = markMatches(doc, search);
    setCount(hits.current.length);
    show(0);
    return () => {
      hits.current.flat().forEach((mark) => mark.replaceWith(...mark.childNodes));
      hits.current = [];
      doc.body.normalize();
    };
  }, [loaded, search]);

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

  const status = !searching ? "" : count ? `${current + 1} of ${count}` : "No results";

  return (
    <section className="source-reader" ref={hostRef} aria-label={`Source ${filename}`} onKeyDown={focusSearch}>
      <header className="sr-bar">
        <FileText size={15} strokeWidth={1.8} className="sr-icon" aria-hidden="true" />
        <h2 className="sr-name" title={filename}>
          {filename}
        </h2>
        <div className="sr-search" role="search">
          <Search size={13} strokeWidth={2} className="sr-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={search}
            placeholder="Find in source"
            aria-label="Find in source"
            spellCheck={false}
            disabled={!body}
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
      {body ? (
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

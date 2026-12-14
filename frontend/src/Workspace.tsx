import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Boxes,
  Check,
  CheckCircle2,
  CircleAlert,
  CloudUpload,
  Download,
  FileText,
  Paperclip,
  Plus,
  Sparkles,
} from "lucide-react";
import { analyzeTopics, type TopicOption } from "./results/topics";
import {
  addPoint,
  addSection,
  buildOutline,
  outlineKey,
  removePoint,
  removeSection,
  setPointText,
  setSectionTitle,
  type Outline,
} from "./results/outline";
import { parseRunText, type Plan, type Run } from "./results/schema";
import { passagesOf } from "./results/DocumentReader";
import { Report, outlineText } from "./results/Results";
import "./workspace.css";

/* ------------------------------------------------------------------ types */

type Msg = {
  id: string;
  role: "agent" | "user";
  text: string;
  kind?: "topics" | "plan";
  options?: TopicOption[];
  recommended?: string | null;
};

type ProjectMeta = {
  id: string;
  title: string;
  module: string;
  university: string;
  filename: string;
  kind: "embedded" | "local";
  createdAt: string;
};

type ProjectState = {
  messages: Msg[];
  topic: { id: string; title: string } | null;
  outline: Outline | null;
  approval: string | null;
  notice: string;
  busy: boolean;
  updated: boolean;
  attachments: { key: string; name: string }[];
};

type Projects = Record<string, ProjectState>;

const EMPTY: ProjectState = {
  messages: [],
  topic: null,
  outline: null,
  approval: null,
  notice: "",
  busy: false,
  updated: false,
  attachments: [],
};

const MAX_SOURCE = 256 * 1024;
const ACCEPT = ".html,.htm,.md,.txt";

/* -------------------------------------------------------------- storage */

const prefix = "ws1:" + location.pathname + ":";

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(prefix + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}
function writeJSON(key: string, value: unknown): boolean {
  try {
    sessionStorage.setItem(prefix + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
function readText(key: string): string | null {
  try {
    return sessionStorage.getItem(prefix + key);
  } catch {
    return null;
  }
}
function writeText(key: string, value: string): boolean {
  try {
    sessionStorage.setItem(prefix + key, value);
    return true;
  } catch {
    return false;
  }
}

/* --------------------------------------------------------------- helpers */

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "id-" + Math.random().toString(36).slice(2) + Date.now();

function save(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,noscript,template").forEach((n) => n.remove());
  doc.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
  doc
    .querySelectorAll("p,li,tr,h1,h2,h3,h4,h5,h6,section,article,header,footer,div")
    .forEach((n) => n.append("\n"));
  return (doc.body?.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const VIEWER_CSP = "default-src 'none'; style-src 'unsafe-inline'";

function viewableHtml(raw: string): {
  head: string;
  body: HTMLElement | null;
  attributes: string;
  htmlAttributes: string;
} {
  const doc = new DOMParser().parseFromString(raw, "text/html");
  doc
    .querySelectorAll("script,iframe,object,embed,link,base,meta")
    .forEach((node) => node.remove());
  doc.querySelectorAll("form").forEach((form) => {
    const parent = form.parentNode as Node | null;
    let child = form.firstChild;
    while (parent && child) {
      parent.insertBefore(child, form);
      child = form.firstChild;
    }
    form.remove();
  });
  doc.querySelectorAll("*").forEach((element) => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.replace(/\s+/g, "").toLowerCase();
      if (
        name.startsWith("on") ||
        name === "srcdoc" ||
        name === "target" ||
        name === "href" ||
        name.endsWith(":href") ||
        name === "ping" ||
        name === "action" ||
        name === "formaction" ||
        value.startsWith("javascript:")
      )
        element.removeAttribute(attribute.name);
    }
  });
  const body = doc.body;
  const serializeAttributes = (element: Element | null) =>
    element
      ? [...element.attributes]
          .map((attr) => ` ${attr.name}="${escapeHtml(attr.value)}"`)
          .join("")
      : "";
  return {
    head: doc.head?.innerHTML ?? "",
    body,
    attributes: serializeAttributes(body),
    htmlAttributes: serializeAttributes(doc.documentElement),
  };
}

function originalFrameDocument(raw: string, filename: string): string {
  const isHtml = /\.html?$/i.test(filename);
  const rendered = isHtml
    ? (() => {
        const view = viewableHtml(raw);
        const body = view.body?.innerHTML ?? "";
        return `<!doctype html><html${view.htmlAttributes}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${VIEWER_CSP}">${view.head}</head><body${view.attributes}>${body}</body></html>`;
      })()
    : `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${VIEWER_CSP}"><style>body{margin:0;padding:28px;background:#fff;color:#17202a;font:15px/1.6 system-ui,sans-serif}pre{white-space:pre-wrap;margin:0;font:inherit}</style></head><body><pre>${escapeHtml(raw)}</pre></body></html>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(filename)}</title><style>html,body,iframe{margin:0;padding:0;width:100%;height:100%;border:0}iframe{display:block}</style></head><body><iframe title="${escapeHtml(filename)}" sandbox="" referrerpolicy="no-referrer" srcdoc="${escapeHtml(rendered)}"></iframe></body></html>`;
}

function openOriginalDocument(raw: string, filename: string): boolean {
  const child = window.open("", "_blank");
  if (!child) return false;
  child.document.open();
  child.document.write(originalFrameDocument(raw, filename));
  child.document.close();
  return true;
}

export function toSourceText(name: string, raw: string): string {
  const text = /\.html?$/i.test(name) ? htmlToText(raw) : raw;
  return text.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

type InstructionPiece = { text: string; label: string; line: number };

const ACTION_WORD =
  /^(?:write|analy[sz]e|discuss|evaluate|critically\s+\w+|compare|contrast|explain|describe|present|produce|create|develop|design|review|examine|justify|reflect|include|demonstrate|identify|outline|structure|submit|provide|use|cite|reference|argue|assess|investigate|apply|synthesi[sz]e|conclude|introduce|implement|train|build|test|run|code|compute|visuali[sz]e)\b/i;
const MODAL_ACTION =
  /\b(?:you\s+)?(?:must|should|need(?:s)?\s+to|are\s+(?:required|expected)\s+to|is\s+required\s+to)\s+(?:write|analy[sz]e|discuss|evaluate|compare|explain|describe|present|produce|create|develop|design|review|examine|justify|reflect|include|demonstrate|identify|outline|structure|submit|provide|use|cite|reference|argue|assess|investigate|apply|synthesi[sz]e|implement|train|build|test|run|code|compute|visuali[sz]e)\b/i;
const ACTION_ANYWHERE =
  /\b(?:write|analy[sz]e|discuss|evaluate|compare|contrast|explain|describe|present|produce|create|develop|design|review|examine|justify|reflect|include|demonstrate|identify|outline|structure|submit|provide|cite|reference|argue|assess|investigate|apply|synthesi[sz]e|conclude|introduce|implement|train|build|test|run|code|compute|visuali[sz]e)\b/i;
const INSTRUCTION_NOISE =
  /\b(?:plagiarism|academic misconduct|late submission|extension policy|turnitin|word\s+count\s+penalt|proofread)\b/i;

function instructionSentences(line: string): string[] {
  const cleaned = line
    .replace(/^\s*(?:[-•*]|\d{1,2}[.)]|[a-z][.)])\s+/i, "")
    .replace(
      /^\s*(?:task|assignment|question|deliverable|requirement|instructions?)\s*\d{0,2}\s*[:\-–—]\s*/i,
      "",
    )
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/(?<=[.!?])\s+(?=[A-Z“"'])/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 20);
}

function actionInstructions(lines: string[]): InstructionPiece[] {
  const pieces: InstructionPiece[] = [];
  const seen = new Set<string>();
  lines.forEach((line, index) => {
    for (const original of instructionSentences(line)) {
      if (INSTRUCTION_NOISE.test(original)) continue;
      let sentence = original;
      if (!ACTION_WORD.test(sentence) && !MODAL_ACTION.test(sentence)) {
        const action = ACTION_ANYWHERE.exec(sentence);
        if (!action || (action.index > 90 && !MODAL_ACTION.test(sentence)))
          continue;
        sentence = sentence.slice(action.index).trim();
      }
      if (/^(?:examples?|samples?)\s+(?:include|are)\b/i.test(sentence)) continue;
      const key = sentence.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      pieces.push({
        text: sentence.slice(0, 900),
        label: "S" + (index + 1),
        line: index + 1,
      });
    }
  });
  return pieces;
}

function deliverableInstructions(lines: string[]): InstructionPiece[] {
  const pieces: InstructionPiece[] = [];
  const seen = new Set<string>();
  lines.forEach((line, index) => {
    for (const sentence of instructionSentences(line)) {
      if (INSTRUCTION_NOISE.test(sentence)) continue;
      if (
        !/\b(?:essay|reports?|presentations?|poster|portfolio|proposal|case\s+study|literature\s+review|reflective\s+(?:account|report)|artefact|artifact)\b/i.test(
          sentence,
        ) ||
        !/\b(?:assignment|coursework|task|submit|produce|write|deliverable|prepare|create|assessment|required)\b/i.test(
          sentence,
        )
      )
        continue;
      const key = sentence.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      pieces.push({
        text: sentence.slice(0, 900),
        label: "S" + (index + 1),
        line: index + 1,
      });
    }
  });
  return pieces;
}

function inferPlanFocus(run: Run): string | null {
  for (const item of run.plan?.deliverables ?? []) {
    const text = item.description || item.title;
    const match =
      /\b(?:write|prepare|produce|create|present|analy[sz]e|discuss|evaluate|examine|investigate)\b[^.!?]{0,90}?\b(?:on|about|into)\s+(.+)$/i.exec(
        text,
      );
    if (!match?.[1]) continue;
    const focus = match[1]
      .replace(/\s+(?:using|with\s+reference\s+to|drawing\s+on|and\s+(?:include|discuss|evaluate|provide)|in\s+which)\b.*$/i, "")
      .replace(/[;:,.\s]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (focus.length >= 8 && focus.length <= 240) return focus;
  }
  return null;
}

function outlineFromInstructions(run: Run, topic: string): Outline | null {
  const planned = run.plan?.deliverables ?? [];
  if (!planned.length) return null;
  const sections = planned.map((item, index) => {
    const points = (item.description || item.title)
      .split(/(?<=[.!?])\s+|\r?\n+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .slice(0, 8)
      .map((text, point) => ({ key: `p${index}-${point}`, text }));
    return {
      key: "s" + index,
      deliverableId: item.id,
      title: item.title,
      points: points.length ? points : [{ key: `p${index}-0`, text: item.title }],
    };
  });
  return { topic, sections };
}

function deriveLocalPlan(lines: string[]): Plan | null {
  const found = actionInstructions(lines);
  const actions = (found.length ? found : deliverableInstructions(lines)).slice(0, 10);
  if (!actions.length) return null;
  const groups = new Map<string, { pieces: InstructionPiece[]; artifact: string }>();
  let current = "";
  for (const piece of actions) {
    const artifact =
      /\b(literature\s+review|presentation|essay|report|poster|portfolio|proposal|case\s+study|reflective\s+(?:account|report)|artefact|artifact)\b/i.exec(
        piece.text,
      )?.[1].toLowerCase() ?? "";
    if (artifact) current = artifact;
    const key = current || "coursework response";
    const group: { pieces: InstructionPiece[]; artifact: string } =
      groups.get(key) ?? { pieces: [], artifact: key };
    group.pieces.push(piece);
    groups.set(key, group);
  }
  return {
    deliverables: [...groups.values()].slice(0, 6).map((group, index) => {
      const sources = group.pieces
        .map((piece) => piece.label)
        .filter((label, sourceIndex, all) => all.indexOf(label) === sourceIndex);
      return {
        id: "D" + (index + 1),
        title:
          group.artifact === "coursework response"
            ? "Response part " + (index + 1)
            : group.artifact.replace(/\b\w/g, (letter) => letter.toUpperCase()),
        description: group.pieces.map((piece) => piece.text).join("\n"),
        sources,
      };
    }),
    criteria: [],
    assumptions: [],
    optional: [],
    dropped: [],
  };
}

// Build a synthetic run purely from local text so the shared topic analysis
// can run unchanged. Nothing is sent anywhere; this never leaves the browser.
function localRun(text: string, name: string): Run {
  const lines = text.split("\n").slice(0, 400);
  const evidence = lines
    .map((line, i) => ({
      label: "S" + (i + 1),
      id: "line-" + (i + 1),
      line: i + 1,
      text: line.slice(0, 4000),
    }))
    .filter((e) => e.text.trim());
  return {
    status: "incomplete",
    error: null,
    plan: deriveLocalPlan(lines),
    deliverables: [],
    assessment: null,
    trace: {
      runId: null,
      sourceSha256: null,
      sourceName: name,
      coverage: { mode: "full", chunksRead: 1, chunksTotal: 1 },
      providerCalls: [],
      toolCalls: [],
      roleEvidence: {},
      evidence,
      warnings: [],
    },
  };
}

const STOP = new Set(
  "the and for with from that this these those how what why when where which does do is are a an of in on to by as or can could should would will your you it its".split(
    " ",
  ),
);
function keywords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) ?? []).filter(
    (w) => !STOP.has(w),
  );
}

function findExcerpts(run: Run, question: string, limit = 3) {
  const words = keywords(question);
  if (!words.length) return [];
  const rows = passagesOf(run)
    .filter((r) => r.text)
    .map((r) => {
      const hay = (r.text ?? "").toLowerCase();
      const hits = words.filter((w) => hay.includes(w)).length;
      return { row: r, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.row.line - b.row.line);
  return rows.slice(0, limit).map((x) => x.row);
}

function guideUrl(): string | null {
  const content = document
    .querySelector<HTMLMetaElement>('meta[name="original-guide"]')
    ?.content?.trim();
  if (!content) return null;
  try {
    const url = new URL(content, location.href);
    if (url.origin === location.origin) return url.href;
  } catch {
    /* not a resolvable same-origin URL */
  }
  return null;
}

function openGuideWindow(run: Run, href: string): boolean {
  const name =
    "coursework-guide-" +
    (run.trace.sourceSha256 || href).replace(/[^A-Za-z0-9_-]/g, "-").slice(-48);
  const win = window.open(href + "#top?" + Date.now(), name);
  win?.focus();
  return win !== null;
}

function providerName(): string | undefined {
  return document.querySelector<HTMLMetaElement>('meta[name="review-provider"]')
    ?.content;
}

/* ------------------------------------------------------------- component */

export function Workspace({ embeddedText }: { embeddedText: string | null }) {
  const embeddedRun = useMemo<Run | null>(() => {
    if (embeddedText === null) return null;
    try {
      return parseRunText(embeddedText);
    } catch {
      return null;
    }
  }, [embeddedText]);
  const embeddedError = embeddedText !== null && embeddedRun === null;

  const [metas, setMetas] = useState<ProjectMeta[]>(() => {
    const loaded = readJSON<ProjectMeta[]>("projects", []);
    if (!Array.isArray(loaded)) return [];
    return loaded.filter(
      (m) => m && typeof m.id === "string" && typeof m.title === "string",
    );
  });
  const [states, setStates] = useState<Projects>(() => {
    const loaded = readJSON<Projects>("states", {});
    // Never carry a stale in-progress flag across a refresh, and drop
    // malformed entries rather than breaking the workspace.
    const clean: Projects = {};
    for (const [key, value] of Object.entries(loaded)) {
      if (!value || !Array.isArray(value.messages)) continue;
      clean[key] = { ...EMPTY, ...value, busy: false, notice: "" };
    }
    return clean;
  });
  const [activeId, setActiveId] = useState<string | "home">(
    embeddedRun ? "embedded" : "home",
  );
  const [viewResults, setViewResults] = useState(false);
  const seededProjects = useRef(new Set<string>());

  // Ensure the embedded project is always listed.
  useEffect(() => {
    if (!embeddedRun) return;
    setMetas((old) => {
      if (old.some((m) => m.id === "embedded")) return old;
      const meta: ProjectMeta = {
        id: "embedded",
        title: embeddedRun.trace.sourceName || "Coursework review",
        module: "",
        university: "",
        filename: embeddedRun.trace.sourceName || "instructions",
        kind: "embedded",
        createdAt: new Date().toISOString(),
      };
      const next = [meta, ...old];
      writeJSON("projects", next);
      return next;
    });
  }, [embeddedRun]);

  // Open the embedded project conversation for #review/... links.
  useEffect(() => {
    const sync = () => {
      if (embeddedRun && location.hash.startsWith("#review")) {
        setActiveId("embedded");
        setViewResults(false);
      }
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [embeddedRun]);

  // Seed the conversation when a project is open but has no messages yet
  // (covers the initially-open embedded project after a refresh).
  useEffect(() => {
    if (activeId === "home") return;
    if (!metas.some((m) => m.id === activeId)) return;
    if ((states[activeId] ?? EMPTY).messages.length) return;
    if (seededProjects.current.has(activeId)) return;
    seededProjects.current.add(activeId);
    openProject(activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, metas, states]);

  function updateState(id: string, change: (s: ProjectState) => ProjectState) {
    setStates((old) => {
      const next = { ...old, [id]: change(old[id] ?? EMPTY) };
      writeJSON("states", next);
      return next;
    });
  }

  function runFor(meta: ProjectMeta): Run | null {
    if (meta.kind === "embedded") {
      const updated = readText("run:embedded");
      if (updated) {
        try {
          return parseRunText(updated);
        } catch {
          /* fall through to the original */
        }
      }
      return embeddedRun;
    }
    const source = readText("src:" + meta.id);
    return source ? localRun(source, meta.filename || meta.title) : null;
  }

  function completedRun(meta: ProjectMeta): Run | null {
    if (meta.kind !== "embedded") return null;
    const run = runFor(meta);
    return run && run.status === "complete" ? run : null;
  }

  /* ------------------------------------------------------- agent logic */

  function push(id: string, msg: Msg) {
    updateState(id, (s) => ({ ...s, messages: [...s.messages, msg] }));
  }
  const agent = (id: string, text: string, extra?: Partial<Msg>) =>
    push(id, { id: uid(), role: "agent", text, ...extra });
  const user = (id: string, text: string) =>
    push(id, { id: uid(), role: "user", text });

  function offerTopics(id: string, run: Run, fallbackTitle = "Coursework task") {
    const analysis = analyzeTopics(run);
    if (analysis.prescribed) {
      chooseTopic(id, run, { id: "prescribed", title: analysis.prescribed.title });
      return;
    }
    if (analysis.options.length) {
      agent(
        id,
        "I found these possible directions in the brief. Choose one, send its number, or write your own focus in plain words.",
        {
          kind: "topics",
          options: analysis.options,
          recommended: analysis.recommendedId,
        },
      );
    } else {
      const title =
        analysis.question?.text?.slice(0, 240) ||
        inferPlanFocus(run) ||
        fallbackTitle.trim() ||
        "Coursework task";
      chooseTopic(id, run, { id: "draft", title });
    }
  }

  function chooseTopic(
    id: string,
    run: Run,
    choice: { id: string; title: string },
  ) {
    const outline =
      outlineFromInstructions(run, choice.title) ?? buildOutline(run, choice.title);
    updateState(id, (s) => ({
      ...s,
      topic: choice,
      outline,
      approval: null,
      notice: "",
    }));
    agent(
      id,
      choice.id === "prescribed"
        ? "The brief fixes the focus as “" +
            choice.title +
            "”. I’ve drafted the plan from the instructions; adjust anything, then approve it."
        : choice.id === "draft"
          ? "I couldn’t find named topic choices, so I drafted the plan from the instructions. Edit it, or tell me your focus in plain words."
          : "Here’s an editable plan for “" +
            choice.title +
            "”, built from the instructions. Adjust anything, then approve it.",
      { kind: "plan" },
    );
  }

  function openProject(id: string) {
    setActiveId(id);
    setViewResults(false);
    const meta = metas.find((m) => m.id === id);
    if (!meta) return;
    const state = states[id] ?? EMPTY;
    if (state.messages.length) return;
    const run = runFor(meta);
    if (!run) {
      agent(
        id,
        "Attach or paste the assignment text with the paperclip below and I will analyse it here in your browser.",
      );
      return;
    }
    const passages = passagesOf(run).filter((r) => r.text).length;
    const context =
      meta.kind === "embedded"
        ? "This is the private embedded review of “" +
          (run.trace.sourceName || "your brief") +
          "”. " +
          run.deliverables.length +
          " drafts and " +
          (run.assessment?.verdicts.length ?? 0) +
          " criteria were recorded, supported by " +
          passages +
          " saved passages."
        : "Local mode — everything stays in this browser tab and nothing is sent to any provider. I read “" +
          (meta.filename || meta.title) +
          "” (" +
          passages +
          " passages).";
    agent(id, context + " Ask about the brief whenever anything is unclear.");
    offerTopics(id, run, meta.title);
  }

  function planChange(
    outline: Outline,
    text: string,
  ): { outline: Outline; changed: string } | null {
    const tidy = (value: string, max: number) =>
      value.trim().replace(/\s+/g, " ").slice(0, max);
    let match = /^(?:please\s+)?(?:add|include)\s+(?:a\s+)?section\s*(?:called|named|titled)?\s*[:\-–]?\s*(.+)$/is.exec(
      text,
    );
    if (match?.[1]) {
      let next = addSection(outline);
      const section = next.sections[next.sections.length - 1];
      next = setSectionTitle(
        next,
        section.key,
        tidy(match[1].replace(/^(?:about|on)\s+/i, ""), 240),
      );
      return { outline: next, changed: "Section added." };
    }
    match = /^(?:please\s+)?(?:add|include)\s+(?:an?\s+)?(.+?)\s+section\.?$/is.exec(text);
    if (match?.[1] && !/^section\b/i.test(match[1])) {
      let next = addSection(outline);
      const section = next.sections[next.sections.length - 1];
      next = setSectionTitle(
        next,
        section.key,
        tidy(match[1].replace(/^(?:about|on)\s+/i, ""), 240),
      );
      return { outline: next, changed: "Section added." };
    }
    match = /^(?:please\s+)?(?:add|include)\s+(?:a\s+)?(?:point\s+)?(?:about\s+)?(.+?)\s+(?:to|in)\s+section\s+(\d+)\.?$/is.exec(
      text,
    );
    if (match) {
      const section = outline.sections[Number(match[2]) - 1];
      if (!section) return null;
      let next = addPoint(outline, section.key);
      const target = next.sections[Number(match[2]) - 1];
      const point = target.points[target.points.length - 1];
      next = setPointText(next, section.key, point.key, match[1].trim().slice(0, 2000));
      return { outline: next, changed: "Point added." };
    }
    match = /^(?:please\s+)?make\s+section\s+(\d+)\s+(?:about|focus\s+on)\s+(.+)$/is.exec(
      text,
    );
    if (match) {
      const section = outline.sections[Number(match[1]) - 1];
      if (!section) return null;
      return {
        outline: setSectionTitle(outline, section.key, tidy(match[2], 240)),
        changed: "Section updated.",
      };
    }
    match = /^(?:please\s+)?(?:rename|change|set)\s+section\s+(\d+)\s+(?:title\s+)?(?:to|as|with)\s*[:\-–]?\s*(.+)$/is.exec(
      text,
    );
    if (match) {
      const section = outline.sections[Number(match[1]) - 1];
      if (!section) return null;
      return {
        outline: setSectionTitle(outline, section.key, tidy(match[2], 240)),
        changed: "Section title updated.",
      };
    }
    match = /^(?:please\s+)?(?:rename|change|set)\s+(?:the\s+)?(.+?)\s+section\s+(?:title\s+)?(?:to|as)\s*[:\-–]?\s*(.+)$/is.exec(
      text,
    );
    if (match && !/^\d+$/.test(match[1].trim())) {
      const wanted = match[1].trim().toLowerCase();
      const section = outline.sections.find((item) => {
        const title = item.title.trim().toLowerCase();
        return title === wanted || (wanted.length > 3 && title.includes(wanted));
      });
      if (!section) return null;
      return {
        outline: setSectionTitle(outline, section.key, tidy(match[2], 240)),
        changed: "Section title updated.",
      };
    }
    match = /^(?:please\s+)?(?:change|replace|rewrite|edit)\s+point\s+(\d+)(?:\s+(?:of|in)\s+section\s+(\d+))?\s+(?:to|as|with)\s*[:\-–]?\s*([\s\S]+)$/i.exec(
      text,
    );
    if (match) {
      const section = match[2]
        ? outline.sections[Number(match[2]) - 1]
        : outline.sections[outline.sections.length - 1];
      const point = section?.points[Number(match[1]) - 1];
      if (!section || !point) return null;
      return {
        outline: setPointText(outline, section.key, point.key, match[3].trim().slice(0, 2000)),
        changed: "Point updated.",
      };
    }
    match = /^(?:please\s+)?(?:remove|delete|drop)\s+section\s+(\d+)\.?$/i.exec(text);
    if (match) {
      const section = outline.sections[Number(match[1]) - 1];
      if (!section || outline.sections.length <= 1) return null;
      return { outline: removeSection(outline, section.key), changed: "Section removed." };
    }
    match = /^(?:please\s+)?(?:remove|delete|drop)\s+(?:the\s+)?(.+?)\s+section\.?$/i.exec(text);
    if (match && !/^\d+$/.test(match[1].trim())) {
      const wanted = match[1].trim().toLowerCase();
      const section = outline.sections.find((item) => {
        const title = item.title.trim().toLowerCase();
        return title === wanted || (wanted.length > 3 && title.includes(wanted));
      });
      if (!section || outline.sections.length <= 1) return null;
      return { outline: removeSection(outline, section.key), changed: "Section removed." };
    }
    match = /^(?:please\s+)?(?:remove|delete|drop)\s+point\s+(\d+)(?:\s+(?:of|in)\s+section\s+(\d+))?\.?$/i.exec(
      text,
    );
    if (match) {
      const section = match[2]
        ? outline.sections[Number(match[2]) - 1]
        : outline.sections[outline.sections.length - 1];
      const point = section?.points[Number(match[1]) - 1];
      if (!section || !point || section.points.length <= 1) return null;
      return {
        outline: removePoint(outline, section.key, point.key),
        changed: "Point removed.",
      };
    }
    match = /^(?:please\s+)?(?:add|include)\s+(?:a\s+)?(?:point\s+)?[:\-–]?\s*(.+)$/is.exec(text);
    if (match?.[1]) {
      const last = outline.sections[outline.sections.length - 1];
      let next = addPoint(outline, last.key);
      const points = next.sections[next.sections.length - 1].points;
      next = setPointText(
        next,
        last.key,
        points[points.length - 1].key,
        match[1].trim().slice(0, 2000),
      );
      return { outline: next, changed: "Point added." };
    }
    return null;
  }

  function retitleDraft(id: string, title: string) {
    updateState(id, (s) => ({
      ...s,
      topic: { id: "custom", title },
      outline: s.outline ? { ...s.outline, topic: title } : s.outline,
      approval: null,
    }));
    agent(id, "Focus updated to “" + title + "”. The plan is still editable and needs approval.");
  }

  function reply(id: string, text: string) {
    const meta = metas.find((m) => m.id === id);
    if (!meta) return;
    const run = runFor(meta);
    const state = states[id] ?? EMPTY;
    const trimmed = text.trim();
    if (!trimmed) return;
    user(id, trimmed);
    if (!run) {
      agent(id, "Attach the assignment text first so I have something to work with.");
      return;
    }

    const looksQuestion =
      /[?？]\s*$/.test(trimmed) ||
      /^(what|how|why|does|do|is|are|can|could|where|when|which|should|must|explain|clarify|show)\b/i.test(
        trimmed,
      );
    if (looksQuestion) {
      const rows = findExcerpts(run, trimmed);
      if (rows.length) {
        agent(
          id,
          "Here’s the closest wording I found:\n\n" +
            rows
              .map(
                (r) =>
                  "Line " + r.line + ": “" + (r.text ?? "").trim().slice(0, 500) + "”",
              )
              .join("\n\n") +
            "\n\nIt’s worth checking the original around those lines.",
        );
      } else {
        agent(
          id,
          "I couldn’t find wording in the brief that answers that. Try a couple of the key terms, or check the original document.",
        );
      }
      return;
    }

    const choiceMatch = /^(?:(?:option|number)\s*)?(\d{1,2})(?:st|nd|rd|th)?[.!]?$/i.exec(trimmed);
    const topicMessage = [...state.messages]
      .reverse()
      .find((message) => message.kind === "topics" && message.options?.length);
    if (choiceMatch && topicMessage?.options) {
      const option = topicMessage.options[Number(choiceMatch[1]) - 1];
      if (option) {
        if (state.topic?.id === option.id) {
          agent(id, "That direction is already selected.");
          return;
        }
        chooseTopic(id, run, { id: option.id, title: option.title });
        return;
      }
    }

    if (/^(ok|yes|approve|approved)[.!]?$/i.test(trimmed) && state.outline) {
      approve(id);
      return;
    }

    if (state.outline) {
      const change = planChange(state.outline, trimmed);
      if (change) {
        updateState(id, (s) => ({ ...s, outline: change.outline }));
        agent(
          id,
          change.changed +
            (state.approval
              ? " The plan needs a fresh approval now."
              : " Review and approve it when ready."),
        );
        return;
      }
      if (/^(?:please\s+)?(?:add|include|change|replace|rewrite|edit|remove|delete|drop|make)\b/i.test(trimmed)) {
        agent(
          id,
          "I couldn’t match that to a section or point in the current plan. Name the part and what it should say.",
        );
        return;
      }
    }

    const topicMatch = /^(?:topic|subject)\s*:\s*(.+)$/is.exec(trimmed);
    const plainFocus = topicMatch?.[1] ??
      (!/[\r\n]/.test(trimmed) && trimmed.length >= 8 && trimmed.length <= 240
        ? trimmed
        : "");
    const explicitTopic = Boolean(topicMatch);
    const leadsWithFocus =
      /^(?:my\s+(?:topic|focus)\s+(?:is|will\s+be)|i(?:'d|\s+would)?\s+like\s+to\s+(?:focus\s+on|write\s+about)|i\s+want\s+to\s+(?:focus\s+on|write\s+about)|focus\s+on|write\s+about)\s+/i.test(
        plainFocus,
      );
    if (
      plainFocus &&
      ((!state.topic || state.topic.id === "draft" || leadsWithFocus || explicitTopic) &&
        state.topic?.id !== "prescribed") &&
      !/^(?:add|include|change|replace|rewrite|edit|remove|delete|drop|make|approve)\b/i.test(
        plainFocus,
      )
    ) {
      const natural = plainFocus
        .trim()
        .replace(
          /^(?:my\s+(?:topic|focus)\s+(?:is|will\s+be)|i(?:'d|\s+would)?\s+like\s+to\s+(?:focus\s+on|write\s+about)|i\s+want\s+to\s+(?:focus\s+on|write\s+about)|focus\s+on|write\s+about)\s+/i,
          "",
        )
        .replace(/\s+/g, " ");
      const title = (natural || plainFocus.trim()).slice(0, 240);
      if (state.topic) retitleDraft(id, title);
      else chooseTopic(id, run, { id: "custom", title });
      return;
    }
    if (plainFocus && (leadsWithFocus || explicitTopic) && state.topic?.id === "prescribed") {
      agent(id, "The brief fixes this focus, so I can’t change the topic. You can still change the plan itself.");
      return;
    }
    if (/^plan$/i.test(trimmed) && !state.topic) {
      chooseTopic(id, run, { id: "draft", title: meta.title || "Coursework task" });
      return;
    }
    agent(
      id,
      "I don’t want to guess. Ask about the brief, tell me the focus in plain words, or describe the plan change you want.",
    );
  }

  function approve(id: string) {
    const state = states[id] ?? EMPTY;
    if (!state.outline || !state.topic) return;
    const key = outlineKey(state.topic.title, state.outline);
    if (state.approval === key) return;
    updateState(id, (s) => ({
      ...s,
      approval: s.outline && s.topic ? outlineKey(s.topic.title, s.outline) : null,
    }));
    agent(id, "Plan approved. " + (
      meta2(id)?.kind === "embedded" && providerName()
        ? "You can now choose “Review and generate”."
        : "You can download it now; nothing is sent anywhere here."
    ));
  }
  const meta2 = (id: string) => metas.find((m) => m.id === id);

  async function generate(id: string) {
    const meta = meta2(id);
    const service = providerName();
    const state = states[id] ?? EMPTY;
    if (!meta || meta.kind !== "embedded" || !service || !embeddedRun) return;
    if (!state.outline || !state.topic) return;
    const key = outlineKey(state.topic.title, state.outline);
    if (state.approval !== key) return;
    const outlinePlain = outlineText(state.outline);
    if (
      !state.topic.title.trim() ||
      state.topic.title.length > 500 ||
      /[\r\n]/.test(state.topic.title) ||
      !outlinePlain.trim() ||
      outlinePlain.length > 12000
    )
      return;
    if (
      !confirm(
        "The original guide, chosen topic and outline will be sent to " +
          service +
          " for up to 5 model calls. Continue?",
      )
    )
      return;
    updateState(id, (s) => ({
      ...s,
      busy: true,
      notice:
        "The planner, writer, critic, reviser and grader are creating a fresh version. This can take several minutes. Keep this tab open.",
    }));
    try {
      const res = await fetch(location.pathname, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Review-Action": "approved-plan",
        },
        body: JSON.stringify({
          version: 1,
          runId: (runFor(meta) ?? embeddedRun).trace.runId,
          approved: true,
          topic: state.topic.title.trim(),
          outline: outlinePlain,
        }),
        redirect: "error",
        cache: "no-store",
      });
      if (res.status === 409) {
        updateState(id, (s) => ({ ...s, notice: "A review is already in progress." }));
        return;
      }
      if (res.status === 400) {
        updateState(id, (s) => ({
          ...s,
          notice:
            "The approved topic or outline no longer matches this version. Review and approve it again.",
        }));
        return;
      }
      if (!res.ok) throw Error();
      const result = parseRunText(await res.text());
      if (
        result.status === "failed" ||
        !result.assessment ||
        result.trace.sourceSha256 !== embeddedRun.trace.sourceSha256
      )
        throw Error();
      const saved = writeText("run:embedded", JSON.stringify(result));
      updateState(id, (s) => ({
        ...s,
        notice: "",
        updated: true,
      }));
      agent(
        id,
        "Generation finished" +
          (saved ? "" : " (too large to keep across a refresh, but open now)") +
          ". Use “View results” in the sidebar to read the new report.",
      );
    } catch {
      updateState(id, (s) => ({
        ...s,
        notice:
          "Generation could not finish. Your approved outline is still here. Check the provider connection.",
      }));
    } finally {
      updateState(id, (s) => ({ ...s, busy: false }));
    }
  }

  /* ------------------------------------------------------------ render */

  const activeMeta = activeId !== "home" ? meta2(activeId) : undefined;
  const activeState = activeId !== "home" ? (states[activeId] ?? EMPTY) : EMPTY;
  const activeRun = activeMeta ? runFor(activeMeta) : null;
  const done = activeMeta ? completedRun(activeMeta) : null;
  const activeOriginal =
    activeMeta?.kind === "local" ? readText("raw:" + activeMeta.id) : null;
  const guide = guideUrl();
  const service = providerName();

  if (embeddedError) {
    return (
      <div className="ws-shell ws-center-note">
        <p role="alert">The embedded report data could not be read.</p>
      </div>
    );
  }

  return (
    <div className="ws-shell">
      <aside className="ws-side">
        <button
          className="ws-brand"
          onClick={() => {
            setActiveId("home");
            setViewResults(false);
          }}
        >
          <Boxes size={22} strokeWidth={1.8} />
          <span>CourseworkAgent</span>
        </button>
        <button
          className="ws-new"
          onClick={() => {
            setActiveId("home");
            setViewResults(false);
          }}
        >
          <Plus size={17} />
          New project
        </button>
        <div className="ws-side-label">Recent projects</div>
        <nav className="ws-projects" aria-label="Recent projects">
          {metas.map((m) => (
            <button
              key={m.id}
              className={
                "ws-project" + (activeId === m.id ? " ws-active" : "")
              }
              aria-current={activeId === m.id ? "page" : undefined}
              onClick={() => openProject(m.id)}
            >
              <FileText size={15} />
              <span>{m.title}</span>
              {m.kind === "local" && <small>local</small>}
            </button>
          ))}
          {!metas.length && <p className="ws-side-empty">No projects yet.</p>}
        </nav>
        {activeMeta && (
          <>
            <div className="ws-side-label">Files</div>
            <div className="ws-files">
              {guide && activeMeta.kind === "embedded" && activeRun && (
                <>
                  <button
                    className="ws-file"
                    onClick={() => {
                      if (!openGuideWindow(activeRun, guide))
                        agent(activeMeta.id, "The browser blocked the guide window.");
                    }}
                  >
                    <FileText size={15} />
                    <span>{activeMeta.filename || "Original guide"}</span>
                  </button>
                  <a
                    className="ws-file ws-file-link"
                    href={guide}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <FileText size={15} />
                    <span>Open guide in a new tab</span>
                  </a>
                </>
              )}
              {activeMeta.kind === "local" &&
                activeMeta.filename &&
                (activeOriginal !== null ? (
                  <button
                    className="ws-file"
                    onClick={() => {
                      if (!openOriginalDocument(activeOriginal, activeMeta.filename))
                        agent(activeMeta.id, "The browser blocked the file window.");
                    }}
                  >
                    <FileText size={15} />
                    <span>{activeMeta.filename}</span>
                  </button>
                ) : (
                  <span className="ws-file ws-file-plain">
                    <FileText size={15} />
                    <span>{activeMeta.filename}</span>
                  </span>
                ))}
              {(activeState.attachments ?? []).map((file) => {
                const raw = readText(file.key);
                if (raw === null) return null;
                return (
                  <button
                    key={file.key}
                    className="ws-file"
                    onClick={() => {
                      if (!openOriginalDocument(raw, file.name))
                        agent(activeMeta.id, "The browser blocked the file window.");
                    }}
                  >
                    <Paperclip size={15} />
                    <span>{file.name}</span>
                  </button>
                );
              })}
              {done && (
                <button
                  className="ws-file"
                  onClick={() => setViewResults(true)}
                >
                  <CheckCircle2 size={15} />
                  <span>View results</span>
                </button>
              )}
            </div>
          </>
        )}
      </aside>
      <div className="ws-main">
        <header className="ws-crumb">
          <button
            className="ws-crumb-home"
            onClick={() => {
              setActiveId("home");
              setViewResults(false);
            }}
          >
            Home
          </button>
          {activeMeta && (
            <>
              <span className="ws-crumb-sep">/</span>
              <span className="ws-crumb-title">{activeMeta.title}</span>
              <span
                className={
                  "ws-mode " +
                  (activeMeta.kind === "embedded" ? "ws-mode-private" : "")
                }
              >
                {activeMeta.kind === "embedded" ? "Private review" : "Local mode"}
              </span>
            </>
          )}
        </header>
        {activeId === "home" || !activeMeta ? (
          <Home
            onCreated={(id) => openProject(id)}
            createProject={(input) => {
              const meta: ProjectMeta = {
                id: uid(),
                title: input.title || "Untitled project",
                module: input.module,
                university: input.university,
                filename: input.filename,
                kind: "local",
                createdAt: new Date().toISOString(),
              };
              if (!writeText("src:" + meta.id, input.text))
                return {
                  error:
                    "The document is too large to keep in this tab’s storage. Try a smaller file.",
                };
              if (input.raw !== undefined && !writeText("raw:" + meta.id, input.raw))
                return {
                  error:
                    "The original file is too large to keep safely in this tab’s storage. Try a smaller file.",
                };
              const next = [meta, ...metas].slice(0, 30);
              setMetas(next);
              writeJSON("projects", next);
              return { meta };
            }}
          />
        ) : viewResults && done ? (
          <div className="ws-results">
            <div className="ws-results-bar">
              <button onClick={() => setViewResults(false)}>Back to conversation</button>
            </div>
            <div className="ws-results-body">
              <Report run={done} />
            </div>
          </div>
        ) : (
          <Chat
            key={activeMeta.id}
            meta={activeMeta}
            state={activeState}
            run={activeRun}
            service={service}
            onSend={(text) => reply(activeMeta.id, text)}
            onPickTopic={(option) => {
              const run = runFor(activeMeta);
              if (run) {
                user(activeMeta.id, option.title);
                chooseTopic(activeMeta.id, run, { id: option.id, title: option.title });
              }
            }}
            onOutlineChange={(outline) =>
              updateState(activeMeta.id, (s) => ({ ...s, outline }))
            }
            onApprove={() => approve(activeMeta.id)}
            onGenerate={() => void generate(activeMeta.id)}
            onAttach={(text, name, raw) => {
              const combined =
                (readText("src:" + activeMeta.id) ?? "") + "\n\n" + text;
              if (combined.length > MAX_SOURCE) {
                agent(activeMeta.id, "That file is too large to add to this project’s storage.");
                return;
              }
              const key = "raw-file:" + uid();
              if (!writeText(key, raw)) {
                agent(activeMeta.id, "That file is too large to keep safely in this tab’s storage.");
                return;
              }
              if (!writeText("src:" + activeMeta.id, combined.trim())) {
                agent(activeMeta.id, "The combined text is too large for this tab’s storage.");
                return;
              }
              updateState(activeMeta.id, (s) => ({
                ...s,
                attachments: [...(s.attachments ?? []), { key, name }],
              }));
              agent(
                activeMeta.id,
                "Added “" + name + "” to this project. Re-analysing the text…",
              );
              const run = localRun(combined.trim(), activeMeta.filename || name);
              offerTopics(activeMeta.id, run, activeMeta.title);
            }}
          />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ home */

function Home({
  createProject,
  onCreated,
}: {
  onCreated: (id: string) => void;
  createProject: (input: {
    title: string;
    module: string;
    university: string;
    filename: string;
    text: string;
    raw?: string;
  }) => { meta?: ProjectMeta; error?: string };
}) {
  const [title, setTitle] = useState("");
  const [module, setModule] = useState("");
  const [university, setUniversity] = useState("");
  const [pasted, setPasted] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);

  function select(files: FileList | null) {
    if (!files?.length) return;
    const next = files[0];
    setFile(null);
    if (files.length !== 1 || !/\.(html?|md|txt)$/i.test(next.name))
      return setError("Choose one .html, .htm, .md or .txt file.");
    if (!next.size || next.size > MAX_SOURCE)
      return setError("Choose a non-empty file up to 256 KB.");
    setError("");
    setFile(next);
    if (!title)
      setTitle(
        next.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 200),
      );
  }

  async function submit() {
    setError("");
    if (busy) return;
    let text = pasted.trim();
    let filename = "pasted-text.txt";
    let raw: string | undefined;
    if (file) {
      setBusy(true);
      try {
        raw = await file.text();
        text = toSourceText(file.name, raw);
        filename = file.name;
      } finally {
        setBusy(false);
      }
    } else if (text) {
      raw = text;
      text = toSourceText("pasted.txt", text);
    }
    if (!text) return setError("Paste the assignment text or choose a file first.");
    if (text.length > MAX_SOURCE)
      return setError("The text is too large (256 KB maximum).");
    const result = createProject({
      title: title.trim().slice(0, 200),
      module: module.trim().slice(0, 200),
      university: university.trim().slice(0, 200),
      filename,
      text,
      raw,
    });
    if (result.error) return setError(result.error);
    if (result.meta) onCreated(result.meta.id);
  }

  return (
    <div className="ws-home">
      <div className="ws-home-inner">
        <div className="ws-home-hero">
          <span className="ws-home-icon">
            <Sparkles size={26} />
          </span>
          <h1>New project</h1>
          <p>
            Drop a coursework brief or paste the text below. It is analysed in
            this browser only — nothing is uploaded or sent to any provider.
          </p>
        </div>
        <label
          className={"ws-drop" + (drag ? " ws-drag" : "")}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            select(e.dataTransfer.files);
          }}
        >
          <input
            type="file"
            aria-label="Choose brief file"
            accept={ACCEPT}
            onChange={(e) => {
              select(e.target.files);
              e.target.value = "";
            }}
          />
          <CloudUpload size={26} />
          <strong>{file ? file.name : "Drop a file or browse"}</strong>
          <small>
            {file
              ? Math.ceil(file.size / 1024) + " KB · choose another file"
              : "HTML, Markdown or plain text · 256 KB max"}
          </small>
        </label>
        {!file && (
          <textarea
            className="ws-paste"
            rows={5}
            maxLength={MAX_SOURCE}
            value={pasted}
            placeholder="…or paste the assignment text here"
            aria-label="Paste assignment text"
            onChange={(e) => setPasted(e.target.value)}
          />
        )}
        <div className="ws-home-fields">
          <label>
            <span>
              Title <small>(optional)</small>
            </span>
            <input
              value={title}
              maxLength={200}
              placeholder="Project title"
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            <span>
              University <small>(optional)</small>
            </span>
            <input
              value={university}
              maxLength={200}
              placeholder="University"
              onChange={(e) => setUniversity(e.target.value)}
            />
          </label>
          <label>
            <span>
              Module <small>(optional)</small>
            </span>
            <input
              value={module}
              maxLength={200}
              placeholder="Module"
              onChange={(e) => setModule(e.target.value)}
            />
          </label>
        </div>
        {error && (
          <p className="ws-error" role="alert">
            <CircleAlert size={15} /> {error}
          </p>
        )}
        <button
          className="ws-create"
          disabled={busy || (!file && !pasted.trim())}
          onClick={() => void submit()}
        >
          {busy ? "Reading…" : "Start project"}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ chat */

function Chat({
  meta,
  state,
  run,
  service,
  onSend,
  onPickTopic,
  onOutlineChange,
  onApprove,
  onGenerate,
  onAttach,
}: {
  meta: ProjectMeta;
  state: ProjectState;
  run: Run | null;
  service?: string;
  onSend: (text: string) => void;
  onPickTopic: (option: TopicOption) => void;
  onOutlineChange: (outline: Outline) => void;
  onApprove: () => void;
  onGenerate: () => void;
  onAttach: (text: string, name: string, raw: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [attachError, setAttachError] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ top: scroll.current.scrollHeight });
  }, [state.messages.length, state.busy]);

  const latestPlanId = [...state.messages]
    .reverse()
    .find((message) => message.kind === "plan")?.id;
  const approved =
    state.outline &&
    state.topic &&
    state.approval !== null &&
    state.approval === outlineKey(state.topic.title, state.outline);
  const stale =
    state.outline &&
    state.topic &&
    state.approval !== null &&
    state.approval !== outlineKey(state.topic.title, state.outline);

  function send() {
    const text = draft.trim();
    if (!text || state.busy) return;
    setDraft("");
    onSend(text);
  }

  return (
    <div className="ws-chat">
      <div className="ws-scroll" ref={scroll} aria-live="polite">
        <div className="ws-thread">
          {state.messages.map((m) => (
            <div key={m.id} className={"ws-msg ws-" + m.role}>
              <div className="ws-msg-role">
                {m.role === "agent" ? "Assistant" : "You"}
              </div>
              <div className="ws-msg-body">
                {m.text.split("\n\n").map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
                {m.kind === "topics" && m.options && (
                  <div className="ws-choices">
                    {m.options.map((option, index) => (
                      <button
                        key={option.id}
                        className={
                          "ws-choice" +
                          (state.topic?.id === option.id ? " ws-on" : "")
                        }
                        disabled={state.topic?.id === option.id}
                        onClick={() => onPickTopic(option)}
                      >
                        <small>
                          {index + 1}
                          {" · "}
                          {option.id === m.recommended
                            ? "Recommended · "
                            : ""}
                          {option.origin === "example"
                            ? "Example focus"
                            : option.origin === "research"
                              ? "Research question"
                              : "Stated topic"}
                        </small>
                        <span>{option.title}</span>
                      </button>
                    ))}
                  </div>
                )}
                {m.kind === "plan" && m.id === latestPlanId && state.outline && state.topic && (
                  <PlanEditor
                    outline={state.outline}
                    approved={Boolean(approved)}
                    stale={Boolean(stale)}
                    busy={state.busy}
                    canGenerate={
                      meta.kind === "embedded" && Boolean(service) && Boolean(approved)
                    }
                    service={meta.kind === "embedded" ? service : undefined}
                    onChange={onOutlineChange}
                    onApprove={onApprove}
                    onGenerate={onGenerate}
                  />
                )}
              </div>
            </div>
          ))}
          {state.notice && (
            <p className="ws-status" role="status">
              {state.notice}
            </p>
          )}
        </div>
      </div>
      <div className="ws-composer">
        {meta.kind === "local" && (
          <label className="ws-attach" title="Add a document to this project">
            <Paperclip size={18} />
            <input
              type="file"
              accept={ACCEPT}
              aria-label="Attach document"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (!file.size || file.size > MAX_SOURCE) {
                  setAttachError("Choose a non-empty file up to 256 KB.");
                  return;
                }
                setAttachError("");
                const raw = await file.text();
                onAttach(toSourceText(file.name, raw), file.name, raw);
              }}
            />
          </label>
        )}
        {attachError && (
          <span className="ws-attach-error" role="alert">
            {attachError}
          </span>
        )}
        <textarea
          value={draft}
          rows={1}
          placeholder={
            run
              ? "Ask about the brief or describe a change"
              : "Attach the assignment text first"
          }
          aria-label="Message"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button
          className="ws-send"
          aria-label="Send message"
          disabled={!draft.trim() || state.busy}
          onClick={send}
        >
          <ArrowUp size={18} />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ plan editor */

function PlanEditor({
  outline,
  approved,
  stale,
  busy,
  canGenerate,
  service,
  onChange,
  onApprove,
  onGenerate,
}: {
  outline: Outline;
  approved: boolean;
  stale: boolean;
  busy: boolean;
  canGenerate: boolean;
  service?: string;
  onChange: (outline: Outline) => void;
  onApprove: () => void;
  onGenerate: () => void;
}) {
  const firstPoint = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    firstPoint.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="ws-plan">
      <div className="ws-plan-head">
        <small>PLAN · {outline.topic.slice(0, 120)}</small>
        {approved && (
          <span className="ws-pill" role="status">
            <Check size={13} /> Approved
          </span>
        )}
      </div>
      {stale && (
        <p className="ws-plan-stale" role="status">
          The plan changed since it was approved. Review it and approve again.
        </p>
      )}
      {outline.sections.map((section, index) => (
        <div key={section.key} className="ws-plan-section">
          <div className="ws-plan-title-row">
            <input
              value={section.title}
              maxLength={240}
              aria-label={"Section " + (index + 1) + " title"}
              placeholder={"Section " + (index + 1)}
              onChange={(e) =>
                onChange(setSectionTitle(outline, section.key, e.target.value))
              }
            />
            {outline.sections.length > 1 && (
              <button
                className="ws-plan-remove"
                aria-label={"Remove section " + (index + 1)}
                onClick={() => onChange(removeSection(outline, section.key))}
              >
                ×
              </button>
            )}
          </div>
          {section.points.map((point, pi) => (
            <div key={point.key} className="ws-plan-point">
              <textarea
                ref={index === 0 && pi === 0 ? firstPoint : undefined}
                rows={1}
                value={point.text}
                maxLength={2000}
                aria-label={
                  "Point " + (pi + 1) + " of section " + (index + 1)
                }
                placeholder="Add a point"
                onChange={(e) =>
                  onChange(
                    setPointText(outline, section.key, point.key, e.target.value),
                  )
                }
              />
              {section.points.length > 1 && (
                <button
                  className="ws-plan-remove"
                  aria-label={"Remove point " + (pi + 1) + " of section " + (index + 1)}
                  onClick={() => onChange(removePoint(outline, section.key, point.key))}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          <button
            className="ws-plan-add"
            onClick={() => onChange(addPoint(outline, section.key))}
          >
            + Point
          </button>
        </div>
      ))}
      <div className="ws-plan-actions">
        <button onClick={() => onChange(addSection(outline))}>+ Section</button>
        <button
          className="ws-plan-download"
          onClick={() =>
            save(
              "plan.txt",
              "Topic: " + outline.topic + "\n\n" + outlineText(outline) + "\n",
            )
          }
        >
          <Download size={14} /> Download plan
        </button>
        {!approved && (
          <button className="ws-approve" disabled={busy} onClick={onApprove}>
            {stale ? "Approve again" : "Approve plan"}
          </button>
        )}
        {service && (
          <button
            className="ws-generate"
            disabled={!canGenerate || busy}
            title={
              canGenerate
                ? "Send the approved plan to " + service
                : "Approve the current plan first"
            }
            onClick={onGenerate}
          >
            {busy ? "Generating…" : "Review and generate"}
          </button>
        )}
      </div>
    </div>
  );
}

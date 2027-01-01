import type { AppState } from "./state";
import { MAX_VERSIONS } from "./deliverable";
import { isSupportedSourceName } from "./sources/intake";
import type { Appearance, AssistantState, Chat, Note, Project, RightPane, SavedRun, Source, TrashItem, View, WorkDoc } from "./types";

export const SNAPSHOT_VERSION = 3;

const INVALID_SNAPSHOT =
  "The saved workspace is not in a format this version can read. (code: invalid-snapshot)";
const NEWER_VERSION =
  "The saved workspace was written by a newer version of the app. (code: newer-version)";
const INVALID_STATE = "The workspace state is invalid and was not saved. (code: invalid-state)";

type Mode = "load" | "write";
type Obj = Record<string, unknown>;

function fixedMessage(mode: Mode): string {
  return mode === "load" ? INVALID_SNAPSHOT : INVALID_STATE;
}

function fail(mode: Mode): never {
  throw new Error(fixedMessage(mode));
}

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function obj(value: unknown, mode: Mode): Obj {
  if (!isObj(value)) fail(mode);
  return value;
}

function str(value: unknown, mode: Mode): string {
  if (typeof value !== "string") fail(mode);
  return value;
}

function bool(value: unknown, mode: Mode): boolean {
  if (typeof value !== "boolean") fail(mode);
  return value;
}

function positiveNumber(value: unknown, mode: Mode): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) fail(mode);
  return value;
}

function safeInteger(value: unknown, mode: Mode, min: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) fail(mode);
  return value;
}

function date(value: unknown, mode: Mode): Date {
  if (mode === "write") {
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) fail(mode);
    return value;
  }
  if (typeof value !== "string") fail(mode);
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== value) fail(mode);
  return parsed;
}

function mapArray<T>(value: unknown, mode: Mode, convert: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) fail(mode);
  const result: T[] = [];
  for (const item of value) result.push(convert(item));
  return result;
}

function takeId(value: unknown, mode: Mode, nextId: number, ids: Set<number>): number {
  const id = safeInteger(value, mode, 1);
  if (id >= nextId || ids.has(id)) fail(mode);
  ids.add(id);
  return id;
}

function refId(value: unknown, mode: Mode, nextId: number): number {
  const id = safeInteger(value, mode, 1);
  if (id >= nextId) fail(mode);
  return id;
}

function note(raw: unknown, mode: Mode, nextId: number, ids: Set<number>): Note {
  const value = obj(raw, mode);
  return {
    id: takeId(value.id, mode, nextId, ids),
    text: str(value.text, mode),
    createdAt: date(value.createdAt, mode),
  };
}

function chat(raw: unknown, mode: Mode, nextId: number, ids: Set<number>): Chat {
  const value = obj(raw, mode);
  return {
    id: takeId(value.id, mode, nextId, ids),
    notes: mapArray(value.notes, mode, (item) => note(item, mode, nextId, ids)),
    draft: str(value.draft, mode),
  };
}

function workDoc(raw: unknown, mode: Mode, nextId: number, ids: Set<number>): WorkDoc {
  const value = obj(raw, mode);
  const result: WorkDoc = {
    id: takeId(value.id, mode, nextId, ids),
    title: str(value.title, mode),
    body: str(value.body, mode),
  };
  if (value.versions !== undefined) result.versions = mapArray(value.versions, mode, item => str(item, mode)).slice(-MAX_VERSIONS);
  if (value.revision !== undefined) result.revision = safeInteger(value.revision, mode, 0);
  return result;
}

function source(raw: unknown, mode: Mode, nextId: number, ids: Set<number>): Source {
  const value = obj(raw, mode);
  const filename = str(value.filename, mode);
  if (!isSupportedSourceName(filename)) fail(mode);
  return {
    id: takeId(value.id, mode, nextId, ids),
    filename,
    content: str(value.content, mode),
  };
}

function savedRun(raw: unknown, mode: Mode): SavedRun | undefined {
  if (raw === undefined) return undefined;
  const value = obj(raw, mode);
  const provider = str(value.provider, mode);
  if (provider !== "magnitude" && provider !== "ollama" && provider !== "openai" && provider !== "anthropic") fail(mode);
  const status = str(value.status, mode);
  if (status !== "paused" && status !== "decision" && status !== "cancelled") fail(mode);
  const outputs = mapArray(value.outputs, mode, (item) => str(item, mode));
  if (outputs.length > 3) fail(mode);
  const proposals = value.proposals === undefined ? undefined : mapArray(value.proposals, mode, (item) => str(item, mode));
  if (proposals && proposals.length !== 2) fail(mode);
  const target = value.target === undefined ? undefined : obj(value.target, mode);
  return {
    provider: provider as SavedRun["provider"],
    status: status as SavedRun["status"],
    outputs,
    proposals,
    target: target && { id: safeInteger(target.id, mode, 1), body: str(target.body, mode) },
    autonomous: value.autonomous === true,
    model: str(value.model, mode),
    question: str(value.question, mode),
    decision: str(value.decision, mode),
    revision: str(value.revision, mode),
  };
}

function assistant(raw: unknown, mode: Mode): AssistantState {
  const value = obj(raw, mode);
  return {
    run: savedRun(value.run, mode),
    messages: mapArray(value.messages, mode, (item) => {
      const message = obj(item, mode);
      const role = str(message.role, mode);
      if (role !== "user" && role !== "assistant") fail(mode);
      const refs = message.refs === undefined ? undefined : mapArray(message.refs, mode, (rawRef) => {
        const ref = obj(rawRef, mode);
        const start = safeInteger(ref.start, mode, 0);
        const end = safeInteger(ref.end, mode, start + 1);
        // A short brief is sent whole, so one reference can cover the full context budget.
        if (end > 2_000_000 || end - start > 9000) fail(mode);
        return { sourceId: safeInteger(ref.sourceId, mode, 1), start, end };
      });
      if (refs && (role !== "assistant" || refs.length > 50)) fail(mode);
      const skippedIds = message.skippedIds === undefined ? undefined :
        mapArray(message.skippedIds, mode, id => safeInteger(id, mode, 1));
      return { role: role as "user" | "assistant", content: str(message.content, mode), refs, skippedIds };
    }),
    draft: str(value.draft, mode),
  };
}

function rightPane(raw: unknown, mode: Mode): RightPane {
  const value = str(raw, mode);
  if (value !== "assistant" && value !== "notes") fail(mode);
  return value as RightPane;
}

function appearance(raw: unknown, mode: Mode): Appearance {
  const value = obj(raw, mode);
  const theme = str(value.theme, mode);
  if (theme !== "system" && theme !== "light" && theme !== "dark") fail(mode);
  const accent = str(value.accent, mode);
  if (!/^#[0-9a-fA-F]{6}$/.test(accent)) fail(mode);
  const fontSize = str(value.fontSize, mode);
  if (fontSize !== "small" && fontSize !== "default" && fontSize !== "large" && fontSize !== "xlarge") {
    fail(mode);
  }
  return {
    theme: theme as Appearance["theme"],
    accent,
    fontSize: fontSize as Appearance["fontSize"],
  };
}

function project(raw: unknown, mode: Mode, nextId: number, ids: Set<number>, version: number): Project {
  const value = obj(raw, mode);
  const id = takeId(value.id, mode, nextId, ids);
  const dueDate = value.dueDate === undefined ? undefined : str(value.dueDate, mode);
  if (dueDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) fail(mode);
  const chats = mapArray(value.chats, mode, (item) => chat(item, mode, nextId, ids));
  if (chats.length === 0) fail(mode);
  const activeChatId = refId(value.activeChatId, mode, nextId);
  if (!chats.some((item) => item.id === activeChatId)) fail(mode);
  const docs = mapArray(value.docs, mode, (item) => workDoc(item, mode, nextId, ids));
  const activeDocId = value.activeDocId === null ? null : refId(value.activeDocId, mode, nextId);
  if (activeDocId !== null && !docs.some((item) => item.id === activeDocId)) fail(mode);
  let sources: Source[] = [];
  let activeSourceId: number | null = null;
  if (version === 1) {
    if (value.sources !== undefined || value.activeSourceId !== undefined) fail(mode);
  } else {
    sources = mapArray(value.sources, mode, (item) => source(item, mode, nextId, ids));
    activeSourceId = value.activeSourceId === null ? null : refId(value.activeSourceId, mode, nextId);
    if (activeSourceId !== null && !sources.some((item) => item.id === activeSourceId)) fail(mode);
  }
  let assistantState: AssistantState = { messages: [], draft: "" };
  let pane: RightPane = "assistant";
  if (version < 3) {
    if (value.assistant !== undefined || value.pane !== undefined) fail(mode);
  } else {
    assistantState = assistant(value.assistant, mode);
    pane = rightPane(value.pane, mode);
  }
  const groups = obj(value.groups, mode);
  const result: Project = {
    id,
    title: str(value.title, mode),
    institution: str(value.institution, mode),
    module: str(value.module, mode),
    createdAt: date(value.createdAt, mode),
    chats,
    activeChatId,
    docs,
    activeDocId,
    sources,
    activeSourceId,
    assistant: assistantState,
    pane,
    expanded: bool(value.expanded, mode),
    groups: {
      chats: bool(groups.chats, mode),
      sources: bool(groups.sources, mode),
      work: bool(groups.work, mode),
    },
  };
  if (typeof value.folderKey === "string" && /^[a-f0-9-]{36}$/i.test(value.folderKey)) result.folderKey = value.folderKey;
  if (dueDate !== undefined) result.dueDate = dueDate;
  if (value.dueTime !== undefined) {
    const time = str(value.dueTime, mode);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail(mode);
    result.dueTime = time;
  }
  return result;
}

function trashItem(raw: unknown, mode: Mode, nextId: number, ids: Set<number>, version: number): TrashItem {
  const value = obj(raw, mode);
  const kind = str(value.kind, mode);
  const deletedAt = date(value.deletedAt, mode);
  if (kind === "project") {
    return { kind: "project", item: project(value.item, mode, nextId, ids, version), deletedAt };
  }
  if (kind === "doc") {
    return {
      kind: "doc",
      projectId: refId(value.projectId, mode, nextId),
      item: workDoc(value.item, mode, nextId, ids),
      deletedAt,
    };
  }
  if (kind === "chat") {
    return {
      kind: "chat",
      projectId: refId(value.projectId, mode, nextId),
      item: chat(value.item, mode, nextId, ids),
      deletedAt,
    };
  }
  fail(mode);
}

function view(raw: unknown, mode: Mode, nextId: number, projects: Project[]): View {
  const value = obj(raw, mode);
  const name = str(value.name, mode);
  if (name === "home") return { name: "home" };
  if (name === "create") return { name: "create" };
  if (name !== "project") fail(mode);
  const id = refId(value.id, mode, nextId);
  if (!projects.some((projectItem) => projectItem.id === id)) fail(mode);
  return { name: "project", id };
}

function normalize(raw: unknown, mode: Mode, version: number): AppState {
  const value = obj(raw, mode);
  const nextId = safeInteger(value.nextId, mode, 1);
  const ids = new Set<number>();
  const projects = mapArray(value.projects, mode, (item) => project(item, mode, nextId, ids, version));
  const trash = mapArray(value.trash, mode, (item) => trashItem(item, mode, nextId, ids, version));
  const projectIds = new Set(projects.map((projectItem) => projectItem.id));
  for (const entry of trash) {
    if (entry.kind === "project") projectIds.add(entry.item.id);
  }
  for (const entry of trash) {
    if (entry.kind !== "project" && !projectIds.has(entry.projectId)) fail(mode);
  }
  const chatWidth = value.chatWidth === null ? null : positiveNumber(value.chatWidth, mode);
  return {
    projects,
    trash,
    view: view(value.view, mode, nextId, projects),
    sidebarOpen: bool(value.sidebarOpen, mode),
    chatOpen: bool(value.chatOpen, mode),
    sidebarWidth: positiveNumber(value.sidebarWidth, mode),
    chatWidth,
    appearance: appearance(value.appearance, mode),
    nextId,
    purgeSeq: safeInteger(value.purgeSeq, mode, 0),
  };
}

export function serializeState(state: AppState): string {
  return JSON.stringify({ version: SNAPSHOT_VERSION, state: normalize(state, "write", SNAPSHOT_VERSION) });
}

export function parseSnapshot(text: string): AppState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(INVALID_SNAPSHOT);
  }
  if (!isObj(parsed)) throw new Error(INVALID_SNAPSHOT);
  const version = parsed.version;
  if (typeof version === "number" && version > SNAPSHOT_VERSION) {
    throw new Error(NEWER_VERSION);
  }
  if ((version !== 1 && version !== 2 && version !== 3) || !isObj(parsed.state)) {
    throw new Error(INVALID_SNAPSHOT);
  }
  return normalize(parsed.state, "load", version);
}

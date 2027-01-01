import { deliverableConflict, reviseDoc, saveVersion } from "./deliverable";
import type { Deliverable } from "./deliverable";
import { planSources } from "./sources/intake";
import type { SourceFile } from "./sources/intake";
import type { Appearance, AssistantMessage, Chat, GroupKey, Project, ProjectDraft, SavedRun, TrashItem, View, WorkDoc } from "./types";

export interface AppState {
  projects: Project[];
  trash: TrashItem[];
  view: View;
  sidebarOpen: boolean;
  chatOpen: boolean;
  sidebarWidth: number;
  chatWidth: number | null;
  appearance: Appearance;
  nextId: number;
  purgeSeq: number;
}

export type Action =
  | { type: "hydrate"; state: AppState }
  | { type: "goHome" }
  | { type: "startCreate" }
  | { type: "toggleSidebar" }
  | { type: "toggleChat" }
  | { type: "toggleFocus" }
  | { type: "setSidebarWidth"; width: number }
  | { type: "setChatWidth"; width: number | null }
  | { type: "resetPaneWidths" }
  | { type: "setAppearance"; patch: Partial<Appearance> }
  | { type: "resetAppearance" }
  | { type: "createProject"; draft: ProjectDraft; files: SourceFile[]; now: Date }
  | { type: "updateProject"; projectId: number; draft: ProjectDraft }
  | { type: "trashProject"; projectId: number; now: Date }
  | { type: "trashDoc"; projectId: number; docId: number; now: Date }
  | { type: "trashChat"; projectId: number; chatId: number; now: Date }
  | { type: "restoreTrash"; id: number }
  | { type: "purgeTrash"; id: number }
  | { type: "openProject"; projectId: number }
  | { type: "toggleProject"; projectId: number }
  | { type: "toggleGroup"; projectId: number; group: GroupKey }
  | { type: "openAssistant"; projectId: number }
  | { type: "setAssistantDraft"; projectId: number; draft: string }
  | { type: "saveGuidedRun"; projectId: number; run: SavedRun }
  | { type: "setAssistantMessages"; projectId: number; messages: AssistantMessage[] }
  | { type: "applyProposal"; projectId: number; docId: number; expectedBody: string; body: string }
  | { type: "acceptDeliverable"; projectId: number; proposal: Deliverable }
  | { type: "saveWorkVersion"; projectId: number; docId: number }
  | { type: "restoreWorkVersion"; projectId: number; docId: number; version: number; expectedRevision: number }
  | { type: "newChat"; projectId: number }
  | { type: "selectChat"; projectId: number; chatId: number }
  | { type: "setDraft"; projectId: number; chatId: number; draft: string }
  | { type: "addNote"; projectId: number; chatId: number; now: Date }
  | { type: "newDoc"; projectId: number; initial?: { title: string; body: string } }
  | { type: "selectDoc"; projectId: number; docId: number }
  | { type: "closeDoc"; projectId: number }
  | { type: "renameDoc"; projectId: number; docId: number; title: string }
  | { type: "setDocBody"; projectId: number; docId: number; body: string }
  | { type: "addSources"; projectId: number; files: SourceFile[] }
  | { type: "openSource"; projectId: number; sourceId: number }
  | { type: "closeSource"; projectId: number }
  | { type: "removeSource"; projectId: number; sourceId: number };

export const SIDEBAR_DEFAULT_WIDTH = 220;

export const DEFAULT_ACCENT = "#6548d0";

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "system",
  accent: DEFAULT_ACCENT,
  fontSize: "default",
};

export const initialState: AppState = {
  projects: [],
  trash: [],
  view: { name: "home" },
  sidebarOpen: true,
  chatOpen: true,
  sidebarWidth: SIDEBAR_DEFAULT_WIDTH,
  chatWidth: null,
  appearance: DEFAULT_APPEARANCE,
  nextId: 1,
  purgeSeq: 0,
};

const UNTITLED_CHAT = "New notes";
export const UNTITLED_DOC = "Untitled document";

export function chatTitle(chat: Chat): string {
  const firstLine = chat.notes[0]?.text.split("\n", 1)[0].trim();
  return firstLine || UNTITLED_CHAT;
}

export function docTitle(doc: WorkDoc): string {
  return doc.title.trim() || UNTITLED_DOC;
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function emptyChat(id: number): Chat {
  return { id, notes: [], draft: "" };
}

export function isEmptyChat(chat: Chat): boolean {
  return chat.notes.length === 0 && chat.draft === "";
}

export function hasCentrePane(project: Project): boolean {
  return project.activeSourceId !== null || project.activeDocId !== null || project.sources.length === 0;
}

function mapProject(state: AppState, projectId: number, fn: (project: Project) => Project): AppState {
  return { ...state, projects: state.projects.map((p) => (p.id === projectId ? fn(p) : p)) };
}

function mapChat(project: Project, chatId: number, fn: (chat: Chat) => Chat): Project {
  return { ...project, chats: project.chats.map((c) => (c.id === chatId ? fn(c) : c)) };
}

function mapDoc(project: Project, docId: number, fn: (doc: WorkDoc) => WorkDoc): Project {
  return { ...project, docs: project.docs.map((d) => (d.id === docId ? fn(d) : d)) };
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "hydrate":
      return action.state;
    case "goHome":
      return { ...state, view: { name: "home" } };
    case "startCreate":
      return { ...state, view: { name: "create" } };
    case "toggleSidebar":
      return { ...state, sidebarOpen: !state.sidebarOpen };
    case "toggleChat":
      return { ...state, chatOpen: !state.chatOpen };
    case "toggleFocus": {
      const focused = !state.sidebarOpen && !state.chatOpen;
      return { ...state, sidebarOpen: focused, chatOpen: focused };
    }
    case "setSidebarWidth":
      return { ...state, sidebarWidth: action.width };
    case "setChatWidth":
      return { ...state, chatWidth: action.width };
    case "resetPaneWidths":
      return { ...state, sidebarWidth: SIDEBAR_DEFAULT_WIDTH, chatWidth: null };
    case "setAppearance":
      return { ...state, appearance: { ...state.appearance, ...action.patch } };
    case "resetAppearance":
      return { ...state, appearance: DEFAULT_APPEARANCE };
    case "createProject": {
      const projectId = state.nextId;
      const chatId = projectId + 1;
      const project: Project = {
        id: projectId,
        ...action.draft,
        createdAt: action.now,
        chats: [emptyChat(chatId)],
        activeChatId: chatId,
        docs: [],
        activeDocId: null,
        sources: action.files.map((file, i) => ({ ...file, id: chatId + 1 + i })),
        activeSourceId: action.files.length ? chatId + 1 : null,
        assistant: { messages: [], draft: "" },
        pane: "assistant",
        expanded: true,
        groups: { chats: true, sources: true, work: true },
      };
      return {
        ...state,
        nextId: chatId + 1 + action.files.length,
        chatOpen: true,
        projects: [project, ...state.projects],
        view: { name: "project", id: projectId },
      };
    }
    case "updateProject":
      return mapProject(state, action.projectId, (p) => {
        const { title, institution, module, dueDate } = action.draft;
        const next: Project = { ...p, title, institution, module };
        if (dueDate) next.dueDate = dueDate;
        else delete next.dueDate;
        if (dueDate && action.draft.dueTime) next.dueTime = action.draft.dueTime;
        else delete next.dueTime;
        return next;
      });
    case "trashProject": {
      const project = state.projects.find((p) => p.id === action.projectId);
      if (!project) return state;
      return {
        ...state,
        projects: state.projects.filter((p) => p !== project),
        trash: [{ kind: "project", item: project, deletedAt: action.now }, ...state.trash],
        view: state.view.name === "project" && state.view.id === project.id ? { name: "home" } : state.view,
      };
    }
    case "trashDoc": {
      const project = state.projects.find((p) => p.id === action.projectId);
      const doc = project?.docs.find((d) => d.id === action.docId);
      if (!project || !doc) return state;
      return {
        ...mapProject(state, project.id, (p) => ({
          ...p,
          docs: p.docs.filter((d) => d !== doc),
          activeDocId: p.activeDocId === doc.id ? null : p.activeDocId,
        })),
        trash: [{ kind: "doc", projectId: project.id, item: doc, deletedAt: action.now }, ...state.trash],
      };
    }
    case "trashChat": {
      const project = state.projects.find((p) => p.id === action.projectId);
      const index = project ? project.chats.findIndex((c) => c.id === action.chatId) : -1;
      if (!project || index < 0) return state;
      const chat = project.chats[index];
      const rest = project.chats.filter((c) => c !== chat);
      const sole = rest.length === 0;
      if (sole && isEmptyChat(chat)) return state;
      const chats = sole ? [emptyChat(state.nextId)] : rest;
      const activeChatId =
        project.activeChatId === chat.id ? chats[Math.min(index, chats.length - 1)].id : project.activeChatId;
      return {
        ...mapProject(state, project.id, (p) => ({ ...p, chats, activeChatId })),
        nextId: sole ? state.nextId + 1 : state.nextId,
        trash: [{ kind: "chat", projectId: project.id, item: chat, deletedAt: action.now }, ...state.trash],
      };
    }
    case "restoreTrash": {
      const entry = state.trash.find((t) => t.item.id === action.id);
      if (!entry) return state;
      const trash = state.trash.filter((t) => t !== entry);
      if (entry.kind === "project") {
        return { ...state, trash, projects: [...state.projects, entry.item].sort((a, b) => b.id - a.id) };
      }
      if (!state.projects.some((p) => p.id === entry.projectId)) return state;
      if (entry.kind === "doc") {
        const item = entry.item;
        return {
          ...mapProject(state, entry.projectId, (p) => ({
            ...p,
            docs: [...p.docs, item].sort((a, b) => a.id - b.id),
          })),
          trash,
        };
      }
      const item = entry.item;
      return {
        ...mapProject(state, entry.projectId, (p) => ({
          ...p,
          chats: [...p.chats, item].sort((a, b) => b.id - a.id),
        })),
        trash,
      };
    }
    case "purgeTrash": {
      const entry = state.trash.find((t) => t.item.id === action.id);
      if (!entry) return state;
      return {
        ...state,
        trash: state.trash.filter(
          (t) => t !== entry && !(entry.kind === "project" && t.kind !== "project" && t.projectId === entry.item.id),
        ),
        purgeSeq: state.purgeSeq + 1,
      };
    }
    case "openProject":
      return {
        ...mapProject(state, action.projectId, (p) => ({ ...p, expanded: true })),
        view: { name: "project", id: action.projectId },
      };
    case "toggleProject":
      return mapProject(state, action.projectId, (p) => ({ ...p, expanded: !p.expanded }));
    case "toggleGroup":
      return mapProject(state, action.projectId, (p) => ({
        ...p,
        groups: { ...p.groups, [action.group]: !p.groups[action.group] },
      }));
    case "openAssistant":
      return {
        ...mapProject(state, action.projectId, (p) => ({ ...p, pane: "assistant", expanded: true })),
        chatOpen: true,
        view: { name: "project", id: action.projectId },
      };
    case "setAssistantDraft":
      return mapProject(state, action.projectId, (p) => ({
        ...p,
        assistant: { ...p.assistant, draft: action.draft },
      }));
    case "saveGuidedRun":
      return mapProject(state, action.projectId, (p) => ({ ...p, assistant: { ...p.assistant, run: action.run } }));
    case "applyProposal":
      // Applies only while the document still matches what the agents were given.
      return mapProject(state, action.projectId, (p) =>
        mapDoc(p, action.docId, (d) => (d.body === action.expectedBody ? reviseDoc(d, action.body) : d)),
      );
    case "acceptDeliverable": {
      const project = state.projects.find((p) => p.id === action.projectId);
      const { proposal } = action;
      if (!project || deliverableConflict(project.docs, proposal)) return state;
      const docId = proposal.base?.docId ?? state.nextId;
      return {
        ...mapProject(state, project.id, (p) => ({
          ...(proposal.base
            ? mapDoc(p, docId, (d) => reviseDoc(d, proposal.body))
            : { ...p, docs: [...p.docs, { id: docId, title: proposal.filename, body: proposal.body }] }),
          activeDocId: docId,
          activeSourceId: null,
          groups: { ...p.groups, work: true },
        })),
        nextId: proposal.base ? state.nextId : docId + 1,
      };
    }
    case "saveWorkVersion":
      return mapProject(state, action.projectId, (p) => mapDoc(p, action.docId, saveVersion));
    case "restoreWorkVersion":
      return mapProject(state, action.projectId, (p) =>
        mapDoc(p, action.docId, (d) => {
          const previous = d.versions?.[action.version];
          // The list shown must still describe this document.
          return previous === undefined || (d.revision ?? 0) !== action.expectedRevision ? d : reviseDoc(d, previous);
        }),
      );
    case "setAssistantMessages":
      return mapProject(state, action.projectId, (p) => ({
        ...p,
        assistant: { ...p.assistant, messages: action.messages },
      }));
    case "newChat": {
      const chatId = state.nextId;
      return {
        ...mapProject(state, action.projectId, (p) => ({
          ...p,
          chats: [emptyChat(chatId), ...p.chats],
          activeChatId: chatId,
          pane: "notes",
          groups: { ...p.groups, chats: true },
        })),
        nextId: chatId + 1,
        chatOpen: true,
        view: { name: "project", id: action.projectId },
      };
    }
    case "selectChat":
      return {
        ...mapProject(state, action.projectId, (p) => ({ ...p, activeChatId: action.chatId, pane: "notes" })),
        chatOpen: true,
        view: { name: "project", id: action.projectId },
      };
    case "setDraft":
      return mapProject(state, action.projectId, (p) =>
        mapChat(p, action.chatId, (c) => ({ ...c, draft: action.draft })),
      );
    case "addNote": {
      const noteId = state.nextId;
      return {
        ...mapProject(state, action.projectId, (p) =>
          mapChat(p, action.chatId, (c) => {
            const text = c.draft.trim();
            if (!text) return c;
            return { ...c, draft: "", notes: [...c.notes, { id: noteId, text, createdAt: action.now }] };
          }),
        ),
        nextId: noteId + 1,
      };
    }
    case "newDoc": {
      const docId = state.nextId;
      return {
        ...mapProject(state, action.projectId, (p) => ({
          ...p,
          docs: [...p.docs, { id: docId, title: UNTITLED_DOC, body: "", ...action.initial }],
          activeDocId: docId,
          activeSourceId: null,
          expanded: true,
          groups: { ...p.groups, work: true },
        })),
        nextId: docId + 1,
        view: { name: "project", id: action.projectId },
      };
    }
    case "selectDoc":
      return {
        ...mapProject(state, action.projectId, (p) => ({ ...p, activeDocId: action.docId, activeSourceId: null })),
        view: { name: "project", id: action.projectId },
      };
    case "closeDoc":
      return mapProject(state, action.projectId, (p) => ({ ...p, activeDocId: null }));
    case "addSources": {
      const plan = planSources(state, action.projectId, action.files);
      if (plan.accepted.length === 0) return state;
      const firstId = state.nextId;
      return {
        ...mapProject(state, action.projectId, (p) => ({
          ...p,
          sources: [
            ...p.sources,
            ...plan.accepted.map((file, index) => ({
              id: firstId + index,
              filename: file.filename,
              content: file.content,
            })),
          ],
          expanded: true,
          groups: { ...p.groups, sources: true },
        })),
        nextId: firstId + plan.accepted.length,
      };
    }
    case "openSource": {
      const project = state.projects.find((p) => p.id === action.projectId);
      if (!project?.sources.some((source) => source.id === action.sourceId)) return state;
      return {
        ...mapProject(state, action.projectId, (p) => ({ ...p, activeSourceId: action.sourceId })),
        view: { name: "project", id: action.projectId },
      };
    }
    case "closeSource":
      return mapProject(state, action.projectId, (p) => ({ ...p, activeSourceId: null }));
    case "removeSource": {
      const project = state.projects.find((p) => p.id === action.projectId);
      if (!project?.sources.some((source) => source.id === action.sourceId)) return state;
      return {
        ...mapProject(state, action.projectId, (p) => ({
          ...p,
          sources: p.sources.filter((source) => source.id !== action.sourceId),
          activeSourceId: p.activeSourceId === action.sourceId ? null : p.activeSourceId,
        })),
        purgeSeq: state.purgeSeq + 1,
      };
    }
    case "renameDoc":
      return mapProject(state, action.projectId, (p) =>
        mapDoc(p, action.docId, (d) =>
          d.title === action.title ? d : { ...d, title: action.title, revision: (d.revision ?? 0) + 1 }),
      );
    case "setDocBody":
      return mapProject(state, action.projectId, (p) =>
        mapDoc(p, action.docId, (d) =>
          d.body === action.body ? d : { ...d, body: action.body, revision: (d.revision ?? 0) + 1 }),
      );
  }
}

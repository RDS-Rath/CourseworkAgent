import type { Appearance, Chat, GroupKey, Project, ProjectDraft, View, WorkDoc } from "./types";

export interface AppState {
  projects: Project[];
  view: View;
  sidebarOpen: boolean;
  chatOpen: boolean;
  sidebarWidth: number;
  chatWidth: number | null;
  appearance: Appearance;
  nextId: number;
}

export type Action =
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
  | { type: "createProject"; draft: ProjectDraft; now: Date }
  | { type: "openProject"; projectId: number }
  | { type: "toggleProject"; projectId: number }
  | { type: "toggleGroup"; projectId: number; group: GroupKey }
  | { type: "newChat"; projectId: number }
  | { type: "selectChat"; projectId: number; chatId: number }
  | { type: "setDraft"; projectId: number; chatId: number; draft: string }
  | { type: "addNote"; projectId: number; chatId: number; now: Date }
  | { type: "newDoc"; projectId: number }
  | { type: "selectDoc"; projectId: number; docId: number }
  | { type: "closeDoc"; projectId: number }
  | { type: "renameDoc"; projectId: number; docId: number; title: string }
  | { type: "setDocBody"; projectId: number; docId: number; body: string };

export const SIDEBAR_DEFAULT_WIDTH = 220;

export const DEFAULT_ACCENT = "#6548d0";

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "system",
  accent: DEFAULT_ACCENT,
  fontSize: "default",
};

export const initialState: AppState = {
  projects: [],
  view: { name: "home" },
  sidebarOpen: true,
  chatOpen: true,
  sidebarWidth: SIDEBAR_DEFAULT_WIDTH,
  chatWidth: null,
  appearance: DEFAULT_APPEARANCE,
  nextId: 1,
};

const UNTITLED_CHAT = "New chat";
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
        expanded: true,
        groups: { chats: true, sources: true, work: true },
      };
      return {
        ...state,
        nextId: chatId + 1,
        projects: [project, ...state.projects],
        view: { name: "project", id: projectId },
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
    case "newChat": {
      const chatId = state.nextId;
      return {
        ...mapProject(state, action.projectId, (p) => ({
          ...p,
          chats: [emptyChat(chatId), ...p.chats],
          activeChatId: chatId,
          groups: { ...p.groups, chats: true },
        })),
        nextId: chatId + 1,
        chatOpen: true,
        view: { name: "project", id: action.projectId },
      };
    }
    case "selectChat":
      return {
        ...mapProject(state, action.projectId, (p) => ({ ...p, activeChatId: action.chatId })),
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
          docs: [...p.docs, { id: docId, title: UNTITLED_DOC, body: "" }],
          activeDocId: docId,
          expanded: true,
          groups: { ...p.groups, work: true },
        })),
        nextId: docId + 1,
        view: { name: "project", id: action.projectId },
      };
    }
    case "selectDoc":
      return {
        ...mapProject(state, action.projectId, (p) => ({ ...p, activeDocId: action.docId })),
        view: { name: "project", id: action.projectId },
      };
    case "closeDoc":
      return mapProject(state, action.projectId, (p) => ({ ...p, activeDocId: null }));
    case "renameDoc":
      return mapProject(state, action.projectId, (p) =>
        mapDoc(p, action.docId, (d) => ({ ...d, title: action.title })),
      );
    case "setDocBody":
      return mapProject(state, action.projectId, (p) =>
        mapDoc(p, action.docId, (d) => ({ ...d, body: action.body })),
      );
  }
}

import type { Chat, GroupKey, Project, ProjectDraft, View } from "./types";

export interface AppState {
  projects: Project[];
  view: View;
  sidebarOpen: boolean;
  nextId: number;
}

export type Action =
  | { type: "goHome" }
  | { type: "startCreate" }
  | { type: "toggleSidebar" }
  | { type: "createProject"; draft: ProjectDraft; now: Date }
  | { type: "openProject"; projectId: number }
  | { type: "toggleProject"; projectId: number }
  | { type: "toggleGroup"; projectId: number; group: GroupKey }
  | { type: "newChat"; projectId: number }
  | { type: "selectChat"; projectId: number; chatId: number }
  | { type: "setDraft"; projectId: number; chatId: number; draft: string }
  | { type: "addNote"; projectId: number; chatId: number; now: Date };

export const initialState: AppState = {
  projects: [],
  view: { name: "home" },
  sidebarOpen: true,
  nextId: 1,
};

const UNTITLED_CHAT = "New chat";

export function chatTitle(chat: Chat): string {
  const firstLine = chat.notes[0]?.text.split("\n", 1)[0].trim();
  return firstLine || UNTITLED_CHAT;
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

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "goHome":
      return { ...state, view: { name: "home" } };
    case "startCreate":
      return { ...state, view: { name: "create" } };
    case "toggleSidebar":
      return { ...state, sidebarOpen: !state.sidebarOpen };
    case "createProject": {
      const projectId = state.nextId;
      const chatId = projectId + 1;
      const project: Project = {
        id: projectId,
        ...action.draft,
        createdAt: action.now,
        chats: [emptyChat(chatId)],
        activeChatId: chatId,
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
        view: { name: "project", id: action.projectId },
      };
    }
    case "selectChat":
      return {
        ...mapProject(state, action.projectId, (p) => ({ ...p, activeChatId: action.chatId })),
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
  }
}

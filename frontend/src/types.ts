export interface Note {
  id: number;
  text: string;
  createdAt: Date;
}

export interface Chat {
  id: number;
  notes: Note[];
  draft: string;
}

export interface WorkDoc {
  id: number;
  title: string;
  body: string;
  /** Earlier text, oldest first. */
  versions?: string[];
  /** Counts changes to the title or text. */
  revision?: number;
}

export interface Source {
  id: number;
  filename: string;
  content: string;
}

export interface AssistantMessage {
  skippedIds?: number[];
  refs?: { sourceId: number; start: number; end: number }[];
  role: "user" | "assistant";
  content: string;
}

export interface SavedRun {
  autonomous?: boolean;
  target?: { id: number; body: string };
  proposals?: string[];
  provider: "magnitude" | "ollama" | "openai" | "anthropic";
  model: string;
  status: "paused" | "decision" | "cancelled";
  outputs: string[];
  decision: string;
  question: string;
  revision: string;
}

export interface AssistantState {
  run?: SavedRun;
  messages: AssistantMessage[];
  draft: string;
}

export type RightPane = "assistant" | "notes";

export type GroupKey = "chats" | "sources" | "work";

export interface Project {
  id: number;
  title: string;
  institution: string;
  module: string;
  dueDate?: string;
  dueTime?: string;
  folderKey?: string;
  createdAt: Date;
  chats: Chat[];
  activeChatId: number;
  docs: WorkDoc[];
  activeDocId: number | null;
  sources: Source[];
  activeSourceId: number | null;
  assistant: AssistantState;
  pane: RightPane;
  expanded: boolean;
  groups: Record<GroupKey, boolean>;
}

export interface ProjectDraft {
  title: string;
  institution: string;
  module: string;
  dueDate?: string;
  dueTime?: string;
  folderKey?: string;
}

export type TrashItem =
  | { kind: "project"; item: Project; deletedAt: Date }
  | { kind: "doc"; projectId: number; item: WorkDoc; deletedAt: Date }
  | { kind: "chat"; projectId: number; item: Chat; deletedAt: Date };

export type ThemeChoice = "system" | "light" | "dark";

export type FontSize = "small" | "default" | "large" | "xlarge";

export interface Appearance {
  theme: ThemeChoice;
  accent: string;
  fontSize: FontSize;
}

export type View =
  | { name: "home" }
  | { name: "create" }
  | { name: "project"; id: number };

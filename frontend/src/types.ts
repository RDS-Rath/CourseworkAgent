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

export type GroupKey = "chats" | "sources" | "work";

export interface Project {
  id: number;
  title: string;
  institution: string;
  module: string;
  createdAt: Date;
  chats: Chat[];
  activeChatId: number;
  expanded: boolean;
  groups: Record<GroupKey, boolean>;
}

export interface ProjectDraft {
  title: string;
  institution: string;
  module: string;
}

export type View =
  | { name: "home" }
  | { name: "create" }
  | { name: "project"; id: number };

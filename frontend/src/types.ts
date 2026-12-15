export interface Project {
  id: number;
  title: string;
  institution: string;
  module: string;
  createdAt: Date;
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

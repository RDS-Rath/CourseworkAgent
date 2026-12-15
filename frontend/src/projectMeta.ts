import type { Project } from "./types";

export function projectMeta(project: Project): string {
  return [project.institution, project.module].filter(Boolean).join(" · ");
}

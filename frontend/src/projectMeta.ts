import type { Project } from "./types";

export function projectMeta(project: Project): string {
  return [project.institution, project.module].filter(Boolean).join(" · ");
}

const dueDateFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function formatDueDate(dueDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
  if (!match) return dueDate;
  const [, year, month, day] = match;
  return dueDateFormat.format(new Date(Number(year), Number(month) - 1, Number(day)));
}

export function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

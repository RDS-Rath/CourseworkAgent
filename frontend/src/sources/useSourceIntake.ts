import { useRef, useState } from "react";
import type { ChangeEvent, Dispatch, RefObject } from "react";
import type { Action, AppState } from "../state";
import { planSources, readSourceFile } from "./intake";
import type { SourceFile, SourceRejection } from "./intake";

export interface IntakeNotice {
  projectId: number;
  projectTitle: string;
  added: number;
  renamed: { from: string; to: string }[];
  rejected: SourceRejection[];
}

export function useSourceIntake(stateRef: RefObject<AppState>, dispatch: Dispatch<Action>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<number | null>(null);
  const [notice, setNotice] = useState<IntakeNotice | null>(null);

  const pick = (projectId: number) => {
    targetRef.current = projectId;
    const input = inputRef.current;
    if (!input) return;
    input.value = "";
    input.click();
  };

  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const projectId = targetRef.current;
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (projectId !== null) importFiles(projectId, files);
  };
  const importFiles = (projectId: number, files: File[]) => {
    if (!files.length) return;

    void (async () => {
      try {
        const results = await Promise.all(
          files.map(async (file) => {
            try {
              return await readSourceFile(file);
            } catch {
              const rejection: SourceRejection = { filename: file.name, problem: "unreadable" };
              return rejection;
            }
          }),
        );
        const readFiles: SourceFile[] = [];
        const rejected: SourceRejection[] = [];
        for (const result of results) {
          if ("content" in result) readFiles.push(result);
          else rejected.push(result);
        }
        const latest = stateRef.current;
        const plan = planSources(latest, projectId, readFiles);
        if (plan.accepted.length > 0) {
          dispatch({ type: "addSources", projectId, files: readFiles });
        }
        const project = latest.projects.find((item) => item.id === projectId);
        setNotice({
          projectId,
          projectTitle: project?.title ?? "",
          added: plan.accepted.length,
          renamed: plan.renamed,
          rejected: [...rejected, ...plan.rejected],
        });
      } catch {
        const latest = stateRef.current;
        const project = latest.projects.find((item) => item.id === projectId);
        setNotice({
          projectId,
          projectTitle: project?.title ?? "",
          added: 0,
          renamed: [],
          rejected: files.map((file): SourceRejection => ({ filename: file.name, problem: "unreadable" })),
        });
      }
    })();
  };

  const dismiss = () => setNotice(null);

  return { inputRef, pick, importFiles, onFiles, notice, dismiss };
}

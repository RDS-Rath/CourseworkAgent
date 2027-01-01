import type { SavedRun } from "../types";
import { decisionQuestion } from "./decisionQuestion";

export const STAGES = [
  { name: "Planner", task: "Propose a short work plan based on the supplied brief. List deliverables and identify the first decision." },
  { name: "Specialist", task: "Develop practical steps for carrying out the proposed plan. Flag missing inputs. Produce guidance for the student to use." },
  { name: "Reviewer", task: "Independently check the proposed plan and specialist guidance against the brief. Identify missing requirements and the next action. Do not assign a grade to work that has not been produced." },
];

export const SPECIALIST_FOCUS = ["implementation steps", "requirements and risks"];

// A proposal replaces the whole document, so the model has to be sent all of it
// and have room to return all of it.
export const MAX_TARGET_CHARS = 2500;

// Longer than the native 180 second request limit, so its message normally wins.
export const STEP_TIMEOUT_MS = 190_000;

const TIMEOUT_MESSAGE = "The model took too long to respond. Resume to retry this step. (code: run-timeout)";

/** Stops waiting after a deadline or a cancel. A reply that arrives later is ignored. */
export function bounded<T>(work: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => finish(() => reject(new Error("Run cancelled.")));
    const timer = setTimeout(() => finish(() => reject(new Error(TIMEOUT_MESSAGE))), ms);
    function finish(settle: () => void) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      settle();
    }
    work.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
    if (signal.aborted) cancel();
    else signal.addEventListener("abort", cancel);
  });
}

/** Identifies the project inputs a run was started from. */
export async function projectRevision(project: {
  title: string; institution: string; module: string;
  sources?: { id: number; filename: string; content: string }[];
}): Promise<string> {
  const fingerprint = JSON.stringify([project.title, project.institution, project.module,
    project.sources?.map(s => [s.id, s.filename, s.content])]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprint));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

function stagePrompt(run: SavedRun): string {
  const index = run.outputs.length;
  const prior = run.outputs.map((text, i) => STAGES[i].name + "\n" + text.slice(0, 1100)).join("\n\n");
  return STAGES[index].task + " Cite the source filenames." +
    (run.decision ? "\n\nStudent direction: " + run.decision : "") +
    (index === 0 ? "\nEnd with one line beginning DECISION: followed by a question if a choice would materially change the plan. If the brief fixes the choice, omit that line." + (run.autonomous ? " If there is a choice, state a reversible assumption and proceed." : "") : "") +
    (prior ? "\n\nEarlier agent output for review, which may contain mistakes:\n" + prior : "");
}

const LENGTH_LIMIT = "\nKeep your response below 170 words.";

function specialistPrompt(run: SavedRun, focus: string): string {
  const content = stagePrompt(run) + "\nFocus on " + focus + ".";
  return run.target
    ? content + "\nPropose a complete replacement for the Work document below. Return the whole revised document and keep the parts you do not change.\n\n" + run.target.body
    : content + LENGTH_LIMIT;
}

export interface RunControl {
  pause: boolean;
  signal: AbortSignal;
}

export type RunOutcome = "done" | "paused" | "decision" | "cancelled";

/**
 * Owns stage order and checkpoints. Continues from whatever the saved run has
 * completed. A failed request throws and leaves the last checkpoint in place.
 */
export async function runStages(
  start: SavedRun,
  ask: (content: string) => Promise<string>,
  save: (run: SavedRun) => void,
  control: RunControl,
  timeoutMs = STEP_TIMEOUT_MS,
): Promise<RunOutcome> {
  if (start.status === "cancelled") return "cancelled";
  if (start.status === "decision" && !start.decision) return "decision";
  let run: SavedRun = { ...start, status: "paused" };
  const cancelled = () => {
    save({ ...run, status: "cancelled" });
    return "cancelled" as const;
  };
  const request = (content: string) => bounded(ask(content), timeoutMs, control.signal);
  if (control.signal.aborted) return cancelled();
  save(run);
  try {
    while (run.outputs.length < STAGES.length) {
      if (control.signal.aborted) return cancelled();
      if (control.pause) return "paused";
      const index = run.outputs.length;
      let proposals = run.proposals;
      let reply: string;
      if (index === 1) {
        // Specialists work from the same baseline and never write to it.
        proposals = await Promise.all(SPECIALIST_FOCUS.map(focus => request(specialistPrompt(run, focus))));
        reply = proposals.join("\n\n");
      } else {
        reply = await request(stagePrompt(run) + LENGTH_LIMIT);
      }
      if (control.signal.aborted) return cancelled();
      run = { ...run, proposals, outputs: [...run.outputs, reply] };
      const question = index === 0 ? decisionQuestion(reply, !!run.autonomous) : undefined;
      if (question && !run.decision) {
        save({ ...run, status: "decision", question });
        return "decision";
      }
      save(run);
    }
    return "done";
  } catch (error) {
    if (control.signal.aborted) return cancelled();
    throw error;
  }
}

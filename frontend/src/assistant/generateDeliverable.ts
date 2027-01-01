import { officeBytes } from "./officeDeliverables";
import { assignmentContext, buildRequest } from "./context";
import type { ChatMessage, Passage, Project } from "./context";
import { STEP_TIMEOUT_MS, bounded } from "./coordinator";
import { MAX_BASE_CHARS, MAX_REQUIREMENTS_CHARS, deliverableTarget, extractFile, filenameProblem, formatInstructions, officeProblems } from "../deliverable";
import type { Deliverable } from "../deliverable";
import type { WorkDoc } from "../types";

/** The native local model commands reject a longer chat message. */
const MAX_DRAFT_CHARS = 8000;

export interface GeneratedDeliverable extends Deliverable {
  warnings: string[];
  passages: Passage[];
  /** Why the draft needs review. Empty when no sign of thin content was found. */
  review: string[];
  /** What happened about a second model request. Empty when the first draft raised nothing. */
  followUp: string;
}

export interface GenerateOptions {
  /** Permits one more request for a thin Office draft. Leave off where each request is billed. */
  followUp?: boolean;
  signal?: AbortSignal;
  onFollowUp?: () => void;
}

/** Builds a project-grounded file proposal. Nothing is written to Work here. */
export async function generateDeliverable(
  input: { project: Project; documents: WorkDoc[]; activeDocId: number | null; filename: string; requirements: string },
  ask: (system: string, messages: ChatMessage[]) => Promise<string>,
  options: GenerateOptions = {},
): Promise<GeneratedDeliverable> {
  const { filename } = input;
  const requirements = input.requirements.trim();
  const problem = filenameProblem(filename);
  if (problem) throw new Error(problem);
  if (!requirements) throw new Error("Describe what the file needs to contain.");
  if (requirements.length > MAX_REQUIREMENTS_CHARS) throw new Error(`Keep requirements to ${MAX_REQUIREMENTS_CHARS} characters.`);
  const base = deliverableTarget(input.documents, filename, input.activeDocId);
  if (base && base.body.length > MAX_BASE_CHARS) {
    throw new Error(`${filename} is too long to revise in one request (${MAX_BASE_CHARS} characters at most). Use a new file name.`);
  }
  const passages = await assignmentContext(input.project, `${filename}\n${requirements}`);
  const content = base?.body
    ? `Original file ${filename}:\n${base.body}\n\nReturn the whole revised file. Keep unaffected passages and apply this change:\n${requirements}`
    : `File name: ${filename}\nRequirements:\n${requirements}`;
  const request = buildRequest(input.project, [{ role: "user", content: "file" }], passages);
  const system = `${request.system}\n${formatInstructions(filename)}`;
  const read = (reply: string) => {
    const file = extractFile(filename, reply);
    // Confirm the reviewed text can produce the requested Office file before acceptance.
    if (/\.(pptx|docx)$/i.test(filename)) officeBytes(filename, file.body);
    return file;
  };
  // buildRequest shortens chat history, so the file request is passed beside it in full.
  const messages: ChatMessage[] = [{ role: "user", content }];
  let file = read(await ask(system, messages));
  const assess = (body: string) => officeProblems(filename, body, requirements, base?.body);
  let review = assess(file.body);
  let followUp = "";
  if (review.length) {
    if (!options.followUp) {
      followUp = "No second request was sent. Edit the requirements and generate again, or finish the draft in Work.";
    } else if (file.body.length > MAX_DRAFT_CHARS) {
      followUp = "The draft is too long for an automatic second pass. Finish it in Work.";
    } else if (!options.signal?.aborted) {
      options.onFollowUp?.();
      const revise = `That draft needs more substance:\n- ${review.join("\n- ")}\n` +
        "Return the whole file again with these points fixed. Meet the original requirements, including every length limit. Explain and give practical detail instead of adding filler, and do not invent facts.";
      try {
        const reply = await bounded(
          ask(system, [...messages, { role: "assistant", content: file.body }, { role: "user", content: revise }]),
          STEP_TIMEOUT_MS, options.signal ?? new AbortController().signal,
        );
        const second = read(reply);
        const remaining = assess(second.body);
        if (remaining.length < review.length) {
          file = second;
          review = remaining;
          followUp = "One follow-up request revised the first draft.";
        } else {
          followUp = "One follow-up request did not improve the draft, so the first draft is shown.";
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : "The request failed.";
        followUp = `The follow-up failed, so the first draft is shown. ${reason}`;
      }
    }
  }
  return { filename, base, passages, ...file, review, followUp };
}

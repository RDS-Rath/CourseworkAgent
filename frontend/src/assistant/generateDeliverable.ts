import { officeBytes } from "./officeDeliverables";
import { assignmentContext, buildRequest } from "./context";
import type { ChatMessage, Passage, Project } from "./context";
import { MAX_BASE_CHARS, MAX_REQUIREMENTS_CHARS, deliverableTarget, extractFile, filenameProblem, formatInstructions } from "../deliverable";
import type { Deliverable } from "../deliverable";
import type { WorkDoc } from "../types";

export interface GeneratedDeliverable extends Deliverable {
  warnings: string[];
  passages: Passage[];
}

/** Builds a project-grounded file proposal. Nothing is written to Work here. */
export async function generateDeliverable(
  input: { project: Project; documents: WorkDoc[]; activeDocId: number | null; filename: string; requirements: string },
  ask: (system: string, messages: ChatMessage[]) => Promise<string>,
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
  // buildRequest shortens chat history, so the file request is passed beside it in full.
  const reply = await ask(`${request.system}\n${formatInstructions(filename)}`, [{ role: "user", content }]);
  const file = extractFile(filename, reply);
  // Confirm the reviewed text can produce the requested Office file before acceptance.
  if (/\.(pptx|docx)$/i.test(filename)) officeBytes(filename, file.body);
  return { filename, base, passages, ...file };
}

import { invoke, isTauri } from "@tauri-apps/api/core";
import { contentProblem, filenameProblem } from "./deliverable";
import { officeBytes } from "./assistant/officeDeliverables";

export async function downloadWorkFile(filename: string, body: string): Promise<string> {
  const problem = filenameProblem(filename) ?? contentProblem(filename, body);
  if (problem) return problem;
  try {
    const bytes = /\.(docx|pptx)$/i.test(filename) ? officeBytes(filename, body) : new TextEncoder().encode(body);
    if (isTauri()) {
      const path = await invoke<string>("export_work_file", {filename, bytes: Array.from(bytes)});
      return "Saved to " + path;
    }
    const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return "Download started for " + filename;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

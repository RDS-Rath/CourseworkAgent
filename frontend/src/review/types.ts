export interface ReviewFile {
  name: string;
  bytes: Uint8Array;
  passages: { location: string; text: string }[];
}

export type ReviewStatus = "met" | "partial" | "missing" | "unverified";
export interface ReviewResult {
  grade?: import("./grading").Grade;
  criteria: {
    name: string;
    weight: number | null;
    status: ReviewStatus;
    explanation: string;
    evidence: { filename: string; location: string; quote: string }[];
  }[];
  deliverables: { name: string; status: "present" | "missing" | "unverified"; reason: string }[];
}

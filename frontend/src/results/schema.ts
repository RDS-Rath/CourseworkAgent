export const STATUSES = ["complete", "incomplete", "failed"] as const;
export const VERDICTS = [
  "Met",
  "Partly met",
  "Not met",
  "Cannot judge",
] as const;
export type Status = (typeof STATUSES)[number];
export type Verdict = (typeof VERDICTS)[number];

export type PlanItem = {
  id: string;
  title: string;
  description: string;
  sources: string[];
};
export type Plan = {
  deliverables: PlanItem[];
  criteria: PlanItem[];
  assumptions: PlanItem[];
  optional: PlanItem[];
  dropped: string[];
};
export type Deliverable = {
  id: string;
  title: string;
  filename: string;
  markdown: string | null;
  sha256: string | null;
  words: number;
  citations: string[];
  checks: string[];
};
export type VerdictRow = {
  id: string;
  criterion: string;
  verdict: Verdict;
  evidence: string[];
  comment: string;
};
export type Assessment = {
  weightsInBrief: boolean;
  weightSources: string[];
  verdicts: VerdictRow[];
  overall: string;
  nextSteps: string[];
  assumptions: PlanItem[];
  optionalGuidance: PlanItem[];
  notEvaluated: string[];
  markdown: string;
};
export type Trace = {
  runId: string | null;
  sourceSha256: string | null;
  coverage: {
    mode: "full" | "partial";
    chunksRead: number;
    chunksTotal: number;
  } | null;
  providerCalls: {
    role: string;
    promptChars: number;
    promptSha256: string;
    outputChars: number;
    outputSha256: string;
  }[];
  toolCalls: { tool: string; hits: number | null; line: number | null }[];
  roleEvidence: Record<string, string[]>;
  sourceName?: string | null;
  evidence: { label: string; id: string; line: number; text?: string | null }[];
  warnings: string[];
};
export type Run = {
  status: Status;
  error: string | null;
  plan: Plan | null;
  deliverables: Deliverable[];
  assessment: Assessment | null;
  trace: Trace;
};

export const MAX_RESULTS_BYTES = 8 * 1024 * 1024;
const MAX_ITEMS = 500;
const MAX_TEXT = 600_000;
const SHA = /^[0-9a-f]{64}$/;
const SOURCE = /^S\d{1,3}$/;
const REFERENCE = /^[SD]\d{1,3}$/;
const DELIVERABLE_ID = /^D\d{1,2}$/;

type Obj = Record<string, unknown>;

function fail(path: string, problem: string): never {
  throw new Error(`Invalid results data: ${path} ${problem}.`);
}
function obj(value: unknown, path: string): Obj {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail(path, "must be an object");
  return value as Obj;
}
function str(value: unknown, path: string, max = MAX_TEXT): string {
  if (typeof value !== "string") fail(path, "must be text");
  if ((value as string).length > max) fail(path, "is too long");
  return value as string;
}
function optStr(value: unknown, path: string, max = MAX_TEXT): string | null {
  return value === undefined || value === null ? null : str(value, path, max);
}
function pattern(value: unknown, path: string, re: RegExp): string {
  const text = str(value, path, 200);
  if (!re.test(text)) fail(path, "has an unexpected format");
  return text;
}
function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    fail(path, "must be a non-negative number");
  return value as number;
}
function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(path, "must be true or false");
  return value as boolean;
}
function list<T>(
  value: unknown,
  path: string,
  each: (item: unknown, at: string) => T,
): T[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(path, "must be a list");
  if ((value as unknown[]).length > MAX_ITEMS) fail(path, "has too many items");
  return (value as unknown[]).map((item, i) => each(item, `${path}[${i}]`));
}
const strings = (value: unknown, path: string, max = 5000) =>
  list(value, path, (item, at) => str(item, at, max));
const references = (value: unknown, path: string, re: RegExp) =>
  list(value, path, (item, at) => pattern(item, at, re));

function planItem(value: unknown, path: string): PlanItem {
  const o = obj(value, path);
  return {
    id: str(o.id, `${path}.id`, 20),
    title: str(o.title, `${path}.title`, 2000),
    description: str(o.description, `${path}.description`, 20_000),
    sources: references(o.sources, `${path}.sources`, SOURCE),
  };
}

function parsePlan(value: unknown): Plan {
  const o = obj(value, "artifacts.plan");
  return {
    deliverables: list(o.deliverables, "plan.deliverables", planItem),
    criteria: list(o.criteria, "plan.criteria", planItem),
    assumptions: list(o.assumptions, "plan.assumptions", planItem),
    optional: list(o.optional, "plan.optional", planItem),
    dropped: strings(o.dropped, "plan.dropped"),
  };
}

function parseDeliverable(value: unknown, path: string): Deliverable {
  const o = obj(value, path);
  const sha = optStr(o.sha256, `${path}.sha256`, 64);
  if (sha !== null && !SHA.test(sha))
    fail(`${path}.sha256`, "is not a SHA-256");
  return {
    id: pattern(o.id, `${path}.id`, DELIVERABLE_ID),
    title: str(o.title, `${path}.title`, 2000),
    filename: str(o.filename, `${path}.filename`, 200),
    markdown: optStr(o.markdown, `${path}.markdown`),
    sha256: sha,
    words: count(o.words, `${path}.words`),
    citations: references(o.citations, `${path}.citations`, SOURCE),
    checks: strings(o.checks, `${path}.checks`),
  };
}

function parseAssessment(value: unknown): Assessment {
  const o = obj(value, "artifacts.assessment");
  if (o.marks !== null && o.marks !== undefined)
    fail("assessment.marks", "must be empty; this report never carries marks");
  return {
    weightsInBrief: bool(o.weightsInBrief, "assessment.weightsInBrief"),
    weightSources: references(
      o.weightSources,
      "assessment.weightSources",
      SOURCE,
    ),
    verdicts: list(o.verdicts, "assessment.verdicts", (item, at) => {
      const v = obj(item, at);
      const verdict = str(v.verdict, `${at}.verdict`, 40);
      if (!(VERDICTS as readonly string[]).includes(verdict))
        fail(`${at}.verdict`, "is not a known verdict");
      return {
        id: str(v.id, `${at}.id`, 20),
        criterion: str(v.criterion, `${at}.criterion`, 2000),
        verdict: verdict as Verdict,
        evidence: references(v.evidence, `${at}.evidence`, REFERENCE),
        comment: str(v.comment, `${at}.comment`, 20_000),
      };
    }),
    overall: str(o.overall ?? "", "assessment.overall"),
    nextSteps: strings(o.nextSteps, "assessment.nextSteps"),
    assumptions: list(o.assumptions, "assessment.assumptions", planItem),
    optionalGuidance: list(
      o.optionalGuidance,
      "assessment.optionalGuidance",
      planItem,
    ),
    notEvaluated: strings(o.notEvaluated, "assessment.notEvaluated"),
    markdown: str(o.markdown ?? "", "assessment.markdown"),
  };
}

function parseTrace(value: unknown, document?: unknown): Trace {
  const o = obj(value, "trace");
  const source = document ? obj(document, "document") : {};
  const passages = source.passages ? obj(source.passages, "passages") : {};
  let coverage: Trace["coverage"] = null;
  if (o.coverage !== undefined && o.coverage !== null) {
    const c = obj(o.coverage, "trace.coverage");
    const mode = str(c.mode, "trace.coverage.mode", 20);
    if (mode !== "full" && mode !== "partial")
      fail("trace.coverage.mode", "must be full or partial");
    coverage = {
      mode,
      chunksRead: count(c.chunksRead, "trace.coverage.chunksRead"),
      chunksTotal: count(c.chunksTotal, "trace.coverage.chunksTotal"),
    };
  }
  const roleEvidence: Record<string, string[]> = {};
  if (o.roleEvidence !== undefined && o.roleEvidence !== null) {
    const entries = Object.entries(obj(o.roleEvidence, "trace.roleEvidence"));
    if (entries.length > 50) fail("trace.roleEvidence", "has too many roles");
    for (const [role, labels] of entries)
      roleEvidence[role.slice(0, 40)] = references(
        labels,
        `trace.roleEvidence.${role}`,
        SOURCE,
      );
  }
  const hash = optStr(o.sourceSha256, "trace.sourceSha256", 64);
  if (hash !== null && !SHA.test(hash))
    fail("trace.sourceSha256", "is not a SHA-256");
  return {
    runId: optStr(o.runId, "trace.runId", 100),
    sourceSha256: hash,
    sourceName: optStr(source.name, "sourceName", 255),
    coverage,
    providerCalls: list(o.providerCalls, "trace.providerCalls", (item, at) => {
      const c = obj(item, at);
      return {
        role: str(c.role, `${at}.role`, 40),
        promptChars: count(c.promptChars, `${at}.promptChars`),
        promptSha256: pattern(c.promptSha256, `${at}.promptSha256`, SHA),
        outputChars: count(c.outputChars, `${at}.outputChars`),
        outputSha256: pattern(c.outputSha256, `${at}.outputSha256`, SHA),
      };
    }),
    toolCalls: list(o.toolCalls, "trace.toolCalls", (item, at) => {
      const c = obj(item, at);
      return {
        tool: str(c.tool, `${at}.tool`, 80),
        hits: c.hits === undefined ? null : count(c.hits, `${at}.hits`),
        line: c.line === undefined ? null : count(c.line, `${at}.line`),
      };
    }),
    roleEvidence,
    evidence: list(o.evidence, "trace.evidence", (item, at) => {
      const e = obj(item, at);
      return {
        label: pattern(e.label, `${at}.label`, SOURCE),
        id: str(e.id, `${at}.id`, 200),
        text: optStr(passages[String(e.label)], "evidence.text", 4000),
        line: count(e.line, `${at}.line`),
      };
    }),
    warnings: strings(o.warnings, "trace.warnings"),
  };
}

export function parseRun(raw: unknown): Run {
  const root = obj(raw, "results");
  const status = str(root.status, "status", 20);
  if (!(STATUSES as readonly string[]).includes(status))
    fail("status", "must be complete, incomplete or failed");
  const artifacts = obj(root.artifacts, "artifacts");
  const deliverables = list(
    artifacts.deliverables,
    "artifacts.deliverables",
    parseDeliverable,
  );
  if (new Set(deliverables.map((d) => d.id)).size !== deliverables.length)
    fail("artifacts.deliverables", "has repeated ids");
  return {
    status: status as Status,
    error: optStr(root.error, "error", 2000),
    plan: artifacts.plan === undefined ? null : parsePlan(artifacts.plan),
    deliverables,
    assessment:
      artifacts.assessment === undefined
        ? null
        : parseAssessment(artifacts.assessment),
    trace: parseTrace(root.trace, root.document),
  };
}

export function parseRunText(text: string): Run {
  if (text.length > MAX_RESULTS_BYTES)
    throw new Error("This results file is too large.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This is not valid JSON.");
  }
  return parseRun(data);
}

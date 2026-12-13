import { UserManager, WebStorageStateStore } from "oidc-client-ts";

export type Assignment = {
  id: string;
  title: string;
  module: string;
  filename: string;
  size: number;
  createdAt: string;
  status: "pending" | "uploaded";
  university?: string;
};
type Draft = Omit<Assignment, "createdAt" | "status">;
type Ticket = { url: string; fields: Record<string, string> };
export type ReviewRole = {
  role: string;
  title: string;
  mode: "rule-based";
  status: "ok" | "failed";
  summary: string;
  items: { label: string; line: number | null; text: string }[];
  missing: string[];
  nextSteps: string[];
  grade?: { status: "ungraded"; reason: string; score: null };
};
export type Review = {
  mode: "rule-based";
  label: string;
  context: { title: string; module: string; university?: string };
  roles: ReviewRole[];
  grader: ReviewRole;
};
export type Brief = {
  review?: Review;
  sha256: string | null;
  context?: { title: string; module: string; university?: string };
  lineCount: number;
  truncated: boolean;
  findings: {
    kind: "deadline" | "constraint" | "assessment" | "deliverable";
    line: number;
    text: string;
  }[];
};
export interface Workspace {
  demo: boolean;
  signOut?: () => Promise<void>;
  list(): Promise<Assignment[]>;
  brief(id: string): Promise<Brief>;
  upload(draft: Draft, file: File): Promise<Assignment>;
}

const examples = [
  [
    "Sorting algorithm analysis",
    "COM2048 · Algorithms",
    "sorting-brief.md",
    200,
    "Example University",
  ],
  [
    "Neural network classifier",
    "COM3013 · Machine learning",
    "classifier.zip",
    3198832,
    "Example University",
  ],
  ["Library database design", "COM1025 · Databases", "schema.docx", 123077, ""],
] as const;

function demoWorkspace(): Workspace {
  const key = "courseworkagent.demo.v1";
  function read(): Assignment[] {
    const saved = localStorage.getItem(key);
    if (saved)
      return (JSON.parse(saved) as Assignment[]).map((a) => ({
        ...a,
        university: a.university ?? "",
      }));
    return examples.map(([title, module, filename, size, university], i) => ({
      id: "sample-" + i,
      title,
      module,
      university,
      filename,
      size,
      status: "uploaded",
      createdAt: new Date(Date.now() - (i + 1) * 86400000).toISOString(),
    }));
  }
  return {
    demo: true,
    async brief(id) {
      if (id !== "sample-0")
        throw Error("Choose the sorting example for a sample brief.");
      const sample = read().find((a) => a.id === id);
      const context = {
        title: sample?.title ?? "Sorting algorithm analysis",
        module: sample?.module ?? "COM2048 · Algorithms",
        university: sample?.university ?? "",
      };
      const label =
        `"${context.title}" · ${context.module}` +
        (context.university ? " · " + context.university : "");
      const item = (name: string, line: number, text: string) => ({
        label: name,
        line,
        text,
      });
      const deadline = item(
        "Deadline",
        2,
        "Deadline: 15 January 2027 at 16:00 GMT.",
      );
      const deliverable = item(
        "Deliverable",
        4,
        "Submit a Python file and a benchmark report.",
      );
      const constraint = item(
        "Constraint",
        5,
        "You must not call built-in sorting functions.",
      );
      const rubric = item(
        "Assessment",
        8,
        "Correctness 40%, experiments 30%, discussion 30%.",
      );
      const role = {
        mode: "rule-based" as const,
        status: "ok" as const,
        missing: [],
      };
      const review: Review = {
        mode: "rule-based",
        label: "Rule-based review. No AI model was used and nothing is scored.",
        context,
        roles: [
          {
            ...role,
            role: "requirements",
            title: "Requirements and planning",
            summary: `Found 3 possible requirements in ${label}.`,
            items: [deadline, deliverable, constraint],
            nextSteps: [
              "Record the deadline from line 2.",
              "Plan a task for the deliverable on line 4.",
              "Check 1 constraint before starting work.",
            ],
          },
          {
            ...role,
            role: "assessment",
            title: "Assessment and rubric",
            summary: `Found 1 assessment match in ${label}.`,
            items: [rubric],
            nextSteps: ["Map each weight to a deliverable before planning marks."],
          },
        ],
        grader: {
          ...role,
          role: "grader",
          title: "Evidence check",
          summary:
            "Ungraded: no submission was provided, so no score or marks are given. Evidence found for 3 of 3 checks.",
          items: [
            { ...deadline, label: "Deadline evidence" },
            { ...deliverable, label: "Deliverable evidence" },
            { ...rubric, label: "Rubric evidence" },
          ],
          nextSteps: ["Grading needs a submission. None was provided."],
          grade: {
            status: "ungraded",
            reason: "No submission provided",
            score: null,
          },
        },
      };
      return {
        review,
        context: sample && {
          title: sample.title,
          module: sample.module,
          university: sample.university ?? "",
        },
        sha256: null,
        lineCount: 8,
        truncated: false,
        findings: [
          {
            kind: "deadline",
            line: 2,
            text: "Deadline: 15 January 2027 at 16:00 GMT.",
          },
          {
            kind: "deliverable",
            line: 4,
            text: "Submit a Python file and a benchmark report.",
          },
          {
            kind: "constraint",
            line: 5,
            text: "You must not call built-in sorting functions.",
          },
          {
            kind: "assessment",
            line: 8,
            text: "Correctness 40%, experiments 30%, discussion 30%.",
          },
        ],
      };
    },
    async list() {
      return read();
    },
    async upload(draft) {
      const item: Assignment = {
        ...draft,
        status: "uploaded",
        createdAt: new Date().toISOString(),
      };
      localStorage.setItem(
        key,
        JSON.stringify([item, ...read().filter((a) => a.id !== item.id)]),
      );
      return item;
    },
  };
}

export async function connect(): Promise<
  Workspace | { login: () => Promise<void> }
> {
  if (import.meta.env.VITE_DEMO === "true") return demoWorkspace();
  const {
    VITE_API_URL: base,
    VITE_USER_POOL_ID: pool,
    VITE_CLIENT_ID: client,
    VITE_AUTH_URL: domain,
  } = import.meta.env;
  if (!base || !pool || !domain || !client)
    throw Error("Missing cloud configuration. See the deployment guide.");
  const redirect = location.origin + "/";
  const authority =
    "https://cognito-idp." + pool.split("_")[0] + ".amazonaws.com/" + pool;
  const manager = new UserManager({
    authority,
    client_id: client,
    redirect_uri: redirect,
    response_type: "code",
    scope: "openid email",
    loadUserInfo: false,
    automaticSilentRenew: false,
    userStore: new WebStorageStateStore({ store: sessionStorage }),
  });
  const params = new URLSearchParams(location.search);
  if (params.has("code") || params.has("error")) {
    try {
      await manager.signinRedirectCallback();
    } finally {
      history.replaceState({}, "", "/");
    }
  }
  const login = () => manager.signinRedirect();
  const current = await manager.getUser();
  if (!current || current.expired) return { login };

  async function request<T>(path = "", draft?: Draft): Promise<T> {
    const user = await manager.getUser();
    if (!user || user.expired) {
      await login();
      throw Error("Your session expired. Sign in again.");
    }
    const response = await fetch(
      base.replace(/\/$/, "") + "/v1/assignments" + path,
      {
        method: draft ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + user.access_token,
          ...(draft && { "Content-Type": "application/json" }),
        },
        body: draft && JSON.stringify(draft),
      },
    );
    if (!response.ok) {
      const message = (await response.json().catch(() => ({}))).error;
      throw Error(
        message || "Unable to load the assignment. Please try again.",
      );
    }
    return response.json();
  }
  const get = async (id: string) =>
    (await request<{ assignment: Assignment }>("/" + id)).assignment;
  return {
    demo: false,
    brief: (id) => request<Brief>("/" + id + "/brief"),
    async signOut() {
      await manager.removeUser();
      location.assign(
        domain +
          "/logout?" +
          new URLSearchParams({ client_id: client, logout_uri: redirect }),
      );
    },
    async list() {
      const { assignments } = await request<{ assignments: Assignment[] }>();
      for (const [i, item] of assignments.entries()) {
        if (item.status === "pending") assignments[i] = await get(item.id);
      }
      return assignments;
    },
    async upload(draft, file) {
      const { upload } = await request<{ upload: Ticket }>("", draft);
      const form = new FormData();
      for (const [key, value] of Object.entries(upload.fields))
        form.append(key, value);
      form.append("file", file);
      const result = await fetch(upload.url, { method: "POST", body: form });
      if (!result.ok)
        throw Error(
          "Storage rejected the upload. Retry to get a fresh upload link.",
        );
      return get(draft.id);
    },
  };
}

import { drafts, questions, plain, restore, type Answers } from "./guidance";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  LayoutDashboard,
  MessagesSquare,
  ListChecks,
  Files,
  Map as MapIcon,
  Library,
  Presentation,
  Sparkles,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
} from "lucide-react";
import {
  MAX_RESULTS_BYTES,
  VERDICTS,
  parseRunText,
  type Deliverable,
  type Run,
  type Verdict,
} from "./schema";
import {
  RenderBlocks,
  headingId,
  outline,
  parseMarkdown,
  plainText,
  splitSlides,
  type Indexed,
} from "./markdown";

export type ResultsRoute =
  | { kind: "embedded"; text: string }
  | { kind: "picker" }
  | { kind: "token"; token: string }
  | { kind: "invalid" };

export function resultsRoute(hash: string): ResultsRoute | null {
  if (hash === "#/results" || hash === "#/results/") return { kind: "picker" };
  if (!hash.startsWith("#/results/")) return null;
  const match = /^#\/results\/([0-9a-f]{32})\/?$/.exec(hash);
  return match ? { kind: "token", token: match[1] } : { kind: "invalid" };
}

type State =
  | { phase: "empty" }
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; run: Run; source: string };

const problem = (error: unknown) =>
  error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : "The results could not be loaded.";

function initial(route: ResultsRoute): State {
  if (route.kind === "token") return { phase: "loading" };
  if (route.kind === "invalid")
    return { phase: "error", message: "This results link is not valid." };
  if (route.kind === "picker") return { phase: "empty" };
  try {
    return {
      phase: "ready",
      run: parseRunText(route.text),
      source: "Embedded report",
    };
  } catch (error) {
    return { phase: "error", message: problem(error) };
  }
}

const safeName = (name: string, fallback: string) =>
  /^[A-Za-z0-9._-]{1,100}$/.test(name) ? name : fallback;

function save(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const VERDICT_CLASS: Record<Verdict, string> = {
  Met: "v-met",
  "Partly met": "v-partly",
  "Not met": "v-not",
  "Cannot judge": "v-cannot",
};

export function Results({ route }: { route: ResultsRoute }) {
  const [state, setState] = useState<State>(() => initial(route));
  const token = route.kind === "token" ? route.token : "";

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/private-results/${token}`, {
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok)
          throw new Error(
            response.status === 404
              ? "These results were not found. The link may have expired."
              : "The results could not be loaded.",
          );
        if (!/json/i.test(response.headers.get("content-type") ?? ""))
          throw new Error("The server did not return JSON.");
        if (
          Number(response.headers.get("content-length") ?? 0) >
          MAX_RESULTS_BYTES
        )
          throw new Error("This results file is too large.");
        const run = parseRunText(await response.text());
        if (!controller.signal.aborted)
          setState({ phase: "ready", run, source: "Private link" });
      } catch (error) {
        if (!controller.signal.aborted)
          setState({ phase: "error", message: problem(error) });
      }
    })();
    return () => controller.abort();
  }, [token]);

  async function openFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_RESULTS_BYTES)
      return setState({
        phase: "error",
        message: "This results file is too large.",
      });
    try {
      setState({
        phase: "ready",
        run: parseRunText(await file.text()),
        source: file.name,
      });
    } catch (error) {
      setState({ phase: "error", message: problem(error) });
    }
  }

  const embedded = route.kind === "embedded";
  return (
    <>
      <header>
        <nav>
          <div className="brand">
            <Boxes size={29} strokeWidth={1.8} />
            CourseworkAgent
          </div>
          {!embedded && (
            <a className="rs-back" href="#/">
              <ArrowLeft size={16} />
              Dashboard
            </a>
          )}
        </nav>
      </header>
      <main className="rs">
        {state.phase === "ready" ? (
          <Report
            run={state.run}
            linked={embedded}

            onReset={embedded ? undefined : () => setState({ phase: "empty" })}
          />
        ) : (
          <section className="rs-open">
            <h1>Results report</h1>
            {state.phase === "loading" && (
              <p aria-live="polite">Loading results…</p>
            )}
            {state.phase === "error" && <p role="alert">{state.message}</p>}
            {state.phase !== "loading" && !embedded && (
              <label className="drop rs-drop">
                <input
                  type="file"
                  accept=".json,application/json"
                  aria-label="Choose results.json"
                  onChange={(e) => {
                    void openFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <FileText size={28} />
                <strong>Choose a results.json file</strong>
                <small>
                  It opens in this browser tab. Nothing is uploaded.
                </small>
              </label>
            )}
          </section>
        )}
      </main>
    </>
  );
}

type Tab =
  "questions" | "overview" | "criteria" | "deliverables" | "plan" | "sources";
const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["questions", "Questions"],
  ["criteria", "Feedback"],
  ["deliverables", "Drafts"],
  ["plan", "Plan"],
  ["sources", "Sources"],
];

export function gapsOf(run: Run): string[] {
  const gaps: string[] = [];
  const { assessment: a, trace } = run;
  if (!a) gaps.push("No formative assessment was produced.");
  const notEvaluated = new Set([
    ...(a?.notEvaluated ?? []),
    ...(run.plan?.dropped ?? []),
  ]);
  notEvaluated.forEach((item) =>
    gaps.push(`Not evaluated (over the planning limits): ${item}`),
  );
  for (const d of run.deliverables) {
    if (d.markdown === null)
      gaps.push(`${d.id} ${d.title}: no content was produced.`);
    for (const check of d.checks)
      if (d.markdown !== null) gaps.push(`${d.id} ${d.title}: ${check}`);
  }
  for (const v of a?.verdicts ?? []) {
    if (v.verdict !== "Met")
      gaps.push(
        `${v.id} ${v.verdict}: ${v.criterion}` +
          (v.verdict === "Cannot judge"
            ? " (the evidence did not allow a judgement)"
            : ""),
      );
    if (v.verdict !== "Cannot judge" && !v.evidence.length)
      gaps.push(`${v.id}: a verdict was given without cited evidence.`);
  }
  if (trace.coverage?.mode === "partial")
    gaps.push(
      `Only part of the brief was read (${trace.coverage.chunksRead} of ${trace.coverage.chunksTotal} sections).`,
    );
  trace.warnings.forEach((w) => gaps.push(`Warning: ${w}`));
  return gaps;
}

const icons = {
  overview: LayoutDashboard,
  questions: MessagesSquare,
  criteria: ListChecks,
  deliverables: Files,
  plan: MapIcon,
  sources: Library,
};
const routes: Record<Tab, string> = {
  overview: "overview",
  questions: "questions",
  criteria: "feedback",
  deliverables: "drafts",
  plan: "plan",
  sources: "sources",
};
export function readPage(hash: string, run: Run, total: number) {
  const [root, route, child] = hash.split("/");
  const tab =
    root === "#review"
      ? (TABS.find(([key]) => routes[key] === route)?.[0] ?? "overview")
      : "overview";
  const active =
    tab === "deliverables"
      ? (run.deliverables.find((d) => d.id === child)?.id ?? "")
      : "";
  const index =
    tab === "questions" &&
    Number.isInteger(Number(child)) &&
    Number(child) > 0 &&
    Number(child) <= total
      ? Number(child) - 1
      : -1;
  return { tab, active, index };
}
export function parentPage(page: ReturnType<typeof readPage>): Tab {
  return page.active || page.index >= 0 ? page.tab : "overview";
}
function sectionName(key: Tab) {
  return TABS.find(([k]) => k === key)?.[1];
}

export function Report({
  run,
  onReset,
  initialPath,
  linked = false,
}: {
  run: Run;
  onReset?: () => void;
  initialPath?: string;
  linked?: boolean;
}) {
  const [path, setPath] = useState(
    () =>
      initialPath ??
      (linked && typeof location !== "undefined" ? location.hash : ""),
  );
  useEffect(() => {
    if (!linked) return;
    const sync = () => setPath(location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [linked]);
  const [answers, reply] = useState<Answers>({});
  const [message, notify] = useState("");
  const items = useMemo(() => questions(run), [run]);
  const edited = useMemo(() => drafts(run, answers), [answers, run]);
  const answered = items.filter((q) => answers[q.id]?.trim());
  const original = run.assessment?.verdicts ?? [];
  const issues = original.filter((v) => v.verdict !== "Met");
  const page = readPage(path, run, items.length);
  const { tab, active, index } = page;
  const parent = parentPage(page);
  function go(next: Tab, doc = "", i = -1) {
    const child =
      next === "questions" && i >= 0
        ? "/" + (i + 1)
        : next === "deliverables" && doc
          ? "/" + doc
          : "";
    const target = "#review/" + routes[next] + child;
    if (linked && location.hash !== target) history.pushState(null, "", target);
    setPath(target);
    window.scrollTo(0, 0);
  }
  const current = items[index];
  const remaining = items.length - answered.length;
  const pending = items.findIndex((q) => !answers[q.id]?.trim());
  const lines = new Map(run.trace.evidence.map((s) => [s.label, s.line]));
  const packet = {
    version: 1,
    runId: run.trace.runId,
    responses: answered.map((q) => ({ ...q, answer: answers[q.id].trim() })),
  };
  useEffect(() => {
    if (!answered.length) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [answered.length]);
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState<Run | null>(null);
  const service =
    typeof document === "undefined"
      ? undefined
      : document.querySelector<HTMLMetaElement>('meta[name="review-provider"]')
          ?.content;
  async function review() {
    if (
      !service ||
      !confirm(
        "Send the original brief, existing drafts and your replies to " +
          service +
          " for revision and grading? This uses your provider allowance.",
      )
    )
      return;
    setBusy(true);
    notify(
      "The critic, writer and grader are reviewing your answers. This can take several minutes. Keep this tab open.",
    );
    try {
      const res = await fetch(location.pathname, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Review-Action": "reassess",
        },
        body: JSON.stringify({
          ...packet,
          responses: packet.responses.map(({ id, answer }) => ({ id, answer })),
        }),
        redirect: "error",
        cache: "no-store",
      });
      if (res.status === 409) {
        notify("A review is already in progress.");
        return;
      }
      if (res.status === 400) {
        notify("Check the version and try a smaller batch of replies.");
        return;
      }
      if (!res.ok) throw Error();
      const result = parseRunText(await res.text());
      if (
        result.status === "failed" ||
        !result.assessment ||
        result.trace.sourceSha256 !== run.trace.sourceSha256
      )
        throw Error();
      window.scrollTo(0, 0);
      if (linked) history.replaceState(null, "", "#review/overview");
      setUpdated(result);
      notify("");
    } catch {
      notify(
        "The review could not finish. Your answers are still here. Check the provider connection.",
      );
    } finally {
      setBusy(false);
    }
  }
  const replyActions = (
    <>
      <h2>{service ? "Review your changes" : "Save your progress"}</h2>
      <p>
        {service
          ? "A revision and a new assessment will use the answers you provide."
          : "Offline mode. Save replies for the revision and grading agents. No replies are sent automatically."}
      </p>
      <div className="rs-actions">
        {service && (
          <button disabled={busy || !answered.length} onClick={review}>
            Revise and reassess
          </button>
        )}
        <button
          disabled={!answered.length}
          onClick={() =>
            save("review-answers.json", JSON.stringify(packet, null, 2))
          }
        >
          Save replies
        </button>
        <label>
          Resume from file
          <input
            type="file"
            disabled={busy}
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              try {
                if (file.size > 8 * 1024 * 1024) throw Error();
                const saved = restore(await file.text(), run, items);
                if (
                  !answered.length ||
                  confirm("Replace your current replies?")
                ) {
                  reply(saved);
                  notify("Replies restored.");
                }
              } catch {
                notify("Choose a replies file saved for this version.");
              }
            }}
          />
        </label>
      </div>
      <p role="status">{message}</p>
    </>
  );
  if (updated)
    return (
      <>
        <button onClick={() => setUpdated(null)}>
          <ArrowLeft size={16} />
          Back to previous version
        </button>
        <Report key={updated.trace.runId} run={updated} linked={linked} />
      </>
    );
  function chips(labels: string[]) {
    return labels.map((l) => {
      const doc = run.deliverables.find((d) => d.id === l);
      return doc ? (
        <button key={l} onClick={() => go("deliverables", l)}>
          {doc.title}
        </button>
      ) : lines.has(l) ? (
        <span className="rs-chip" key={l}>
          Brief line {lines.get(l)}
        </span>
      ) : null;
    });
  }
  return (
    <div className="guided">
      <div className="guide-bar">
        {tab !== "overview" ? (
          <button className="parent-link" onClick={() => go(parent)}>
            <ArrowLeft size={16} />
            Back to {sectionName(parent)}
          </button>
        ) : (
          <strong className="workspace-name">
            <Sparkles size={17} /> Review workspace
          </strong>
        )}
        {onReset && (
          <button
            onClick={() => {
              if (
                !answered.length ||
                confirm(
                  "Discard the replies in this tab and open another file?",
                )
              )
                onReset();
            }}
          >
            Open another file
          </button>
        )}
      </div>
      <nav className="rs-tabs" aria-label="Review sections">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? "on" : ""}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => go(id)}
          >
            {(() => {
              const Icon = icons[id];
              return <Icon size={17} aria-hidden="true" />;
            })()}
            {label}
          </button>
        ))}
      </nav>
      {run.status !== "complete" && (
        <p className="rs-note">
          This run {run.status === "failed" ? "stopped early" : "is incomplete"}
          . Check missing work before using these drafts.
        </p>
      )}
      {answered.length > 0 && (
        <p className="rs-note">
          Your replies are in this tab. The assessment still reflects the
          previous draft. Save your answers before closing.
        </p>
      )}
      {busy && tab !== "questions" && <p role="status">{message}</p>}
      <div className="rs-panel">
        {tab === "overview" && (
          <>
            <section className="guide-hero">
              <div
                className="orbit"
                aria-hidden="true"
                style={
                  {
                    "--percent":
                      (original.length
                        ? (100 * (original.length - issues.length)) /
                          original.length
                        : 0) + "%",
                  } as React.CSSProperties
                }
              >
                <span>
                  <Sparkles size={38} />
                </span>
              </div>
              <small>FORMATIVE REVIEW</small>
              <h1>
                {original.length
                  ? original.length -
                    issues.length +
                    " of " +
                    original.length +
                    " criteria met"
                  : "No assessment yet"}
              </h1>
              <p>
                {issues.length
                  ? issues.length +
                    " criteria need work. Start with the reviewer’s questions."
                  : "Check your drafts and any missing inputs."}{" "}
                {remaining > 0 && remaining + " questions open."}
              </p>
              <div className="rs-actions">
                {items.length > 0 && (
                  <button
                    className="primary"
                    onClick={() =>
                      go("questions", active, Math.max(0, pending))
                    }
                  >
                    {remaining ? "Answer questions" : "Review answers"}
                  </button>
                )}
                <button onClick={() => go("deliverables")}>Read drafts</button>
              </div>
            </section>
            <div className="guide-grid">
              <section>
                <h2>Needs attention</h2>
                {issues.map((v, i) => (
                  <button
                    key={v.id}
                    className="guide-task"
                    onClick={() => go("questions", active, i)}
                  >
                    <span className={"rs-verdict " + VERDICT_CLASS[v.verdict]}>
                      {v.verdict}
                    </span>
                    <strong>{plain(v.criterion)}</strong>
                    <ChevronRight size={18} />
                  </button>
                ))}
                {!issues.length && <p>No open criteria were returned.</p>}
                {run.assessment?.overall && (
                  <details>
                    <summary>Read the reviewer’s feedback</summary>
                    <p>{plain(run.assessment.overall)}</p>
                  </details>
                )}
              </section>
              <section>
                <h2>Your drafts</h2>
                {edited.map((d) => (
                  <button
                    className="guide-task"
                    key={d.id}
                    onClick={() => go("deliverables", d.id)}
                  >
                    <FileText size={18} />
                    <strong>
                      {d.title}
                      <small>
                        {d.missing
                          ? d.missing + " inputs needed"
                          : "View document"}
                      </small>
                    </strong>
                    <ChevronRight size={18} />
                  </button>
                ))}
                <p className="rs-fine">
                  Feedback is based on the supplied brief. Only your university
                  can award a mark.
                </p>
              </section>
            </div>
          </>
        )}
        {tab === "questions" && index < 0 && (
          <section className="question-list">
            <div className="section-intro">
              <div>
                <h1>Questions</h1>
                <p>
                  Start with feedback, then fill in missing details in each
                  draft.
                </p>
              </div>
              <span className="pill">
                {answered.length} of {items.length} answered
              </span>
            </div>
            {items.length > 0 && (
              <section className="guide-chat reply-tools">
                {replyActions}
              </section>
            )}
            {!items.length && <p>No missing information was flagged.</p>}
            {[
              { id: undefined, title: "Reviewer feedback" },
              ...run.deliverables,
            ].map((d) => {
              const group = items
                .map((q, i) => ({ q, i }))
                .filter(({ q }) => q.document === d.id);
              return group.length ? (
                <section key={d.id ?? "feedback"} className="review-card">
                  <h2>{d.title}</h2>
                  {group.map(({ q, i }) => (
                    <button
                      className="guide-task"
                      key={q.id}
                      onClick={() => go("questions", "", i)}
                    >
                      <span
                        className={
                          answers[q.id]?.trim() ? "number done" : "number"
                        }
                      >
                        {answers[q.id]?.trim() ? "✓" : i + 1}
                      </span>
                      <strong>
                        {plain(q.section.replace(d.title + " · ", ""))}
                      </strong>
                      <ChevronRight size={17} />
                    </button>
                  ))}
                </section>
              ) : null;
            })}
          </section>
        )}
        {tab === "deliverables" && !active && (
          <section>
            <div className="section-intro">
              <div>
                <h1>Drafts</h1>
                <p>
                  Open a document to read, edit missing sections or download a
                  copy.
                </p>
              </div>
            </div>
            <div className="draft-library">
              {edited.map((d) => {
                const slides =
                  d.markdown && splitSlides(parseMarkdown(d.markdown));
                return (
                  <button
                    key={d.id}
                    className="draft-cover"
                    onClick={() => go("deliverables", d.id)}
                  >
                    <span className="cover-art">
                      {slides ? (
                        <Presentation size={44} />
                      ) : (
                        <FileText size={44} />
                      )}
                    </span>
                    <strong>{d.title}</strong>
                    <span>
                      {slides
                        ? slides.slides.length + " slides"
                        : d.words.toLocaleString() + " words"}
                      {d.missing > 0
                        ? " · " + d.missing + " inputs needed"
                        : ""}
                    </span>
                    <span className="open-draft">
                      Open draft <ChevronRight size={18} />
                    </span>
                  </button>
                );
              })}
            </div>
            {!edited.length && <p>No drafts were produced.</p>}
          </section>
        )}
        {tab === "questions" &&
          index >= 0 &&
          (current ? (
            <section className="guide-chat">
              <h1>Question {index + 1}</h1>
              <div className="guide-bar">
                <strong>
                  {answered.length} of {items.length} answered
                </strong>
                <progress value={answered.length} max={items.length} />
              </div>
              <label>
                Choose a question
                <select
                  value={index}
                  onChange={(e) =>
                    go("questions", active, Number(e.target.value))
                  }
                >
                  {items.map((q, i) => (
                    <option key={q.id} value={i}>
                      {answers[q.id]?.trim() ? "✓ " : ""}
                      {i + 1}. {q.section}
                    </option>
                  ))}
                </select>
              </label>
              <div className="guide-message">
                <small>{current.document ? "WRITING AGENT" : "REVIEWER"}</small>
                <h2>{plain(current.section)}</h2>
                <p>{current.prompt}</p>
              </div>
              <label htmlFor="reply">
                {current.document
                  ? "What should the draft say here?"
                  : "What evidence or correction can you provide?"}
              </label>
              <textarea
                id="reply"
                disabled={busy}
                maxLength={6000}
                value={answers[current.id] ?? ""}
                onChange={(e) => {
                  reply({ ...answers, [current.id]: e.target.value });
                  notify("");
                }}
              />
              <p className="rs-fine">
                {current.document
                  ? "Your wording appears in the draft immediately."
                  : "The reviewer will receive this evidence on your next review."}{" "}
                Skip anything you cannot verify. Avoid names or sensitive
                information.
              </p>
              <div className="rs-actions">
                {index > 0 && (
                  <button onClick={() => go("questions", active, index - 1)}>
                    Previous
                  </button>
                )}
                <button
                  className="primary"
                  onClick={() => {
                    const next = items.findIndex(
                      (q, i) => i > index && !answers[q.id]?.trim(),
                    );
                    if (next >= 0) go("questions", active, next);
                    else if (pending >= 0 && pending !== index)
                      go("questions", active, pending);
                    else go("questions");
                  }}
                >
                  {answers[current.id]?.trim() ? "Continue" : "Skip for now"}
                </button>
                {current.document && (
                  <button onClick={() => go("deliverables", current.document)}>
                    Preview draft
                  </button>
                )}
              </div>
              <hr />
              {replyActions}
            </section>
          ) : (
            <p>No questions are waiting.</p>
          ))}
        {tab === "criteria" && (
          <Criteria
            run={run}
            chips={chips}
            answer={(id) =>
              go(
                "questions",
                active,
                items.findIndex((q) => q.id === "criterion-" + id),
              )
            }
          />
        )}
        {tab === "deliverables" && active && (
          <>
            {edited.find((d) => d.id === active)?.missing ? (
              <button
                className="rs-note"
                onClick={() =>
                  go(
                    "questions",
                    active,
                    items.findIndex(
                      (q) => q.document === active && !answers[q.id]?.trim(),
                    ),
                  )
                }
              >
                This draft has unanswered questions. Add missing information →
              </button>
            ) : null}
            <Deliverables
              run={{ ...run, deliverables: edited }}
              active={active}
              onSelect={(id) => go("deliverables", id)}
              chips={chips}
            />
          </>
        )}
        {tab === "plan" && <PlanView run={run} />}
        {tab === "sources" && <Sources run={run} />}
      </div>
    </div>
  );
}
function List({ items, empty }: { items: string[]; empty?: string }) {
  return items.length ? (
    <ul>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  ) : (
    <p className="rs-fine">{empty ?? "None."}</p>
  );
}

function Criteria({
  run,
  chips,
  answer,
}: {
  answer: (id: string) => void;
  run: Run;
  chips: (labels: string[]) => React.ReactNode;
}) {
  const [filter, setFilter] = useState<"all" | Verdict>("all");
  const rows = run.assessment?.verdicts ?? [];
  if (!run.assessment) return <p>No assessment was produced.</p>;
  const shown = rows.filter((r) => filter === "all" || r.verdict === filter);
  return (
    <div className="rs-stack feedback">
      <h1>Feedback</h1>
      <div className="rs-filter" role="group" aria-label="Filter by verdict">
        {(["all", ...VERDICTS] as const).map((v) => (
          <button
            key={v}
            className={filter === v ? "on" : ""}
            aria-pressed={filter === v}
            onClick={() => setFilter(v)}
          >
            {v === "all" ? "All" : v}
          </button>
        ))}
      </div>
      {run.assessment.weightsInBrief && (
        <p className="rs-note">
          The brief states weights or marks
          {run.assessment.weightSources.length
            ? ` (${run.assessment.weightSources.join(", ")})`
            : ""}
          . They are context only; no marks are given.
        </p>
      )}
      {shown.map((r) => (
        <article key={r.id} className="rs-criterion">
          <div className="rs-criterion-head">
            <b>Criterion {r.id.replace(/^C/, "")}</b>
            <span className={"rs-verdict " + VERDICT_CLASS[r.verdict]}>
              {r.verdict}
            </span>
          </div>
          <h2>{plain(r.criterion)}</h2>
          <div className="rs-evidence">
            <small>Evidence</small>
            {r.evidence.length ? (
              chips(r.evidence)
            ) : (
              <span className="rs-fine">none cited</span>
            )}
          </div>
          {r.comment && <p className="rs-comment">{plain(r.comment)}</p>}
          {r.verdict !== "Met" && (
            <button onClick={() => answer(r.id)}>Respond to reviewer</button>
          )}
        </article>
      ))}
      {!shown.length && (
        <p className="rs-fine">No criteria match this filter.</p>
      )}
    </div>
  );
}

function Deliverables({
  run,
  active,
  onSelect,
  chips,
}: {
  run: Run;
  active: string;
  onSelect: (id: string) => void;
  chips: (labels: string[]) => React.ReactNode;
}) {
  if (!run.deliverables.length) return <p>No deliverables were produced.</p>;
  const current =
    run.deliverables.find((d) => d.id === active) ?? run.deliverables[0];
  return (
    <div className="rs-deliverables">
      <nav className="rs-dlist" aria-label="Deliverables">
        {run.deliverables.map((d) => (
          <button
            key={d.id}
            className={d.id === current.id ? "on" : ""}
            aria-current={d.id === current.id}
            onClick={() => onSelect(d.id)}
          >
            <FileText size={16} />
            <span>{d.title}</span>
            {d.markdown === null && <small>Not produced</small>}
          </button>
        ))}
      </nav>
      <DeliverableView key={current.id} d={current} chips={chips} />
    </div>
  );
}

export function DeliverableView({
  d,
  chips,
}: {
  d: Deliverable;
  chips: (labels: string[]) => React.ReactNode;
}) {
  const blocks = useMemo(
    () =>
      d.markdown === null
        ? null
        : parseMarkdown(
            d.markdown.replace(/^# ([^\n]+)\n+/, (full, title: string) =>
              title.trim() === d.title.trim() ? "" : full,
            ),
          ),
    [d.markdown],
  );
  const deck = useMemo(() => (blocks ? splitSlides(blocks) : null), [blocks]);
  const headings = useMemo(() => (blocks ? outline(blocks) : []), [blocks]);
  const prefix = "md-" + d.id;
  return (
    <article className="rs-doc" id={prefix} tabIndex={-1}>
      <div className="rs-doc-head">
        <div>
          <h3>{d.title}</h3>
          <p className="rs-fine">
            {d.words.toLocaleString()} words · Working draft
          </p>
        </div>
        {d.markdown !== null && (
          <div className="rs-actions">
            <button
              onClick={() =>
                save(
                  "draft-" + safeName(d.id, "document") + ".md",
                  d.markdown as string,
                )
              }
            >
              <Download size={16} />
              Download draft
            </button>
          </div>
        )}
      </div>
      {d.checks.length > 0 && (
        <div className="rs-note" role="note">
          <b>Automated checks</b>
          <List items={d.checks} />
        </div>
      )}
      {blocks === null ? (
        <p className="rs-empty">
          No content was produced for this deliverable.
        </p>
      ) : deck ? (
        <Deck deck={deck} prefix={prefix} />
      ) : (
        <>
          {headings.length > 1 && (
            <div className="rs-outline">
              <select
                aria-label="Jump to section"
                value=""
                onChange={(event) => {
                  const target = document.getElementById(
                    event.currentTarget.value,
                  );
                  if (!target) return;
                  target.tabIndex = -1;
                  target.focus({ preventScroll: true });
                  target.scrollIntoView({ block: "start" });
                }}
              >
                <option value="" disabled>
                  Jump to section
                </option>
                {headings.map((h) => (
                  <option key={h.index} value={headingId(prefix, h.index)}>
                    {h.text}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="md">
            <RenderBlocks blocks={blocks} prefix={prefix} />
          </div>
        </>
      )}
      {d.citations.length > 0 && (
        <details>
          <summary>Brief references</summary>
          {chips(d.citations)}
        </details>
      )}
      {blocks && (
        <div className="rs-foot">
          <button
            onClick={() => {
              document.getElementById(prefix)?.focus({ preventScroll: true });
              window.scrollTo(0, 0);
            }}
          >
            Back to top
          </button>
        </div>
      )}
    </article>
  );
}

function Extra({
  items,
  prefix,
  label,
}: {
  items: Indexed[];
  prefix: string;
  label: string;
}) {
  if (!items.length) return null;
  const heads = items.flatMap(({ block }) =>
    block.t === "heading" ? [plainText(block.text)] : [],
  );
  return (
    <details className="rs-extra">
      <summary>
        {label}
        {heads.length
          ? `: ${heads.slice(0, 3).join(", ")}${heads.length > 3 ? ", …" : ""}`
          : ""}
      </summary>
      <div className="md">
        <RenderBlocks blocks={items.map((i) => i.block)} prefix={prefix} />
      </div>
    </details>
  );
}

function Deck({
  deck,
  prefix,
}: {
  deck: NonNullable<ReturnType<typeof splitSlides>>;
  prefix: string;
}) {
  const slides = deck.slides;
  const [n, setN] = useState(0);
  const go = (to: number) => setN(Math.max(0, Math.min(slides.length - 1, to)));
  const slide = slides[n];
  const blocks = slide.blocks.map(({ block }) => block);
  const notes = blocks.findIndex(
    (b) =>
      (b.t === "heading" || b.t === "p") &&
      /^speaker notes:?$/i.test(plainText(b.text).trim()),
  );
  const separateNotes = notes > 0 && notes < blocks.length - 1;
  return (
    <>
      {deck.before.length > 0 && (
        <Extra
          items={deck.before}
          prefix={`${prefix}-pre`}
          label="Before the slides"
        />
      )}
      <div
        className="rs-deck"
        tabIndex={0}
        aria-label="Slides. Use the left and right arrow keys to move between slides."
        onKeyDown={(e) => {
          const keys: Record<string, number> = {
            ArrowRight: n + 1,
            PageDown: n + 1,
            ArrowLeft: n - 1,
            PageUp: n - 1,
            Home: 0,
            End: slides.length - 1,
          };
          if (e.key in keys) {
            e.preventDefault();
            go(keys[e.key]);
          }
        }}
      >
        <div className="rs-deck-bar">
          <button
            onClick={() => go(n - 1)}
            disabled={n === 0}
            aria-label="Previous slide"
          >
            <ChevronLeft size={18} />
          </button>
          <span aria-live="polite">
            Slide {n + 1} of {slides.length}
          </span>
          <button
            onClick={() => go(n + 1)}
            disabled={n === slides.length - 1}
            aria-label="Next slide"
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <section className="rs-slide md" aria-label={slide.title}>
          <RenderBlocks
            blocks={separateNotes ? blocks.slice(0, notes) : blocks}
            prefix={`${prefix}-s${n}`}
          />
        </section>
        {separateNotes && (
          <details key={n} className="rs-extra">
            <summary>Speaker notes</summary>
            <div className="md">
              <RenderBlocks
                blocks={blocks.slice(notes + 1)}
                prefix={prefix + "-notes-" + n}
              />
            </div>
          </details>
        )}
        <ol className="rs-slidelist" aria-label="Jump to slide">
          {slides.map((s, i) => (
            <li key={i}>
              <button
                className={i === n ? "on" : ""}
                title={s.title}
                aria-label={s.title}
                aria-current={i === n}
                onClick={() => go(i)}
              >
                {i + 1}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <Extra
        items={deck.after}
        prefix={`${prefix}-post`}
        label="After the slides"
      />
    </>
  );
}

function PlanView({ run }: { run: Run }) {
  const plan = run.plan;
  if (!plan) return <p>No plan was recorded.</p>;
  const group = (
    title: string,
    items: typeof plan.deliverables,
    empty: string,
  ) => (
    <section>
      <h2>{title}</h2>
      {items.length ? (
        items.map((item) => (
          <article key={item.id} className="rs-plan-item">
            <p>
              <strong>{plain(item.title)}</strong>
            </p>
            {item.description && (
              <p className="rs-prose">{plain(item.description)}</p>
            )}
            {item.sources.length > 0 && (
              <p className="rs-fine">
                Brief lines:{" "}
                {item.sources
                  .map(
                    (id) =>
                      run.trace.evidence.find((e) => e.label === id)?.line,
                  )
                  .filter(Boolean)
                  .join(", ")}
              </p>
            )}
          </article>
        ))
      ) : (
        <p className="rs-fine">{empty}</p>
      )}
    </section>
  );
  return (
    <div className="rs-stack plan">
      <h1>Plan</h1>
      {group("Planned deliverables", plan.deliverables, "None.")}
      {group("Criteria", plan.criteria, "None.")}
      {group(
        "Assumptions",
        plan.assumptions,
        "The planner recorded no assumptions.",
      )}
      {group("Optional guidance", plan.optional, "None.")}
      {plan.dropped.length > 0 && (
        <section>
          <h2>Not assessed</h2>
          <List items={plan.dropped} empty="Nothing was dropped." />
        </section>
      )}
    </div>
  );
}

function Sources({ run }: { run: Run }) {
  const { trace } = run;

  const cov = trace.coverage;
  return (
    <div className="rs-stack sources">
      <h1>Sources</h1>
      <section>
        <h2>Source coverage</h2>
        {cov ? (
          <>
            <p>
              {cov.mode === "full"
                ? "The whole brief was read."
                : "Only part of the brief was read."}{" "}
              {cov.chunksRead} of {cov.chunksTotal} sections.
            </p>
            <div className="rs-bar" aria-hidden="true">
              <span
                style={{
                  width: `${cov.chunksTotal ? Math.min(100, (cov.chunksRead / cov.chunksTotal) * 100) : 0}%`,
                }}
              />
            </div>
          </>
        ) : (
          <p className="rs-fine">No coverage was recorded.</p>
        )}
      </section>
      <section>
        <h2>Where your drafts use the brief</h2>
        {run.deliverables.map((d) => (
          <details key={d.id}>
            <summary>{d.title}</summary>
            <p>
              Brief lines{" "}
              {Array.from(
                new Set(
                  trace.evidence
                    .filter((e) => d.citations.includes(e.label))
                    .map((e) => e.line),
                ),
              )
                .sort((a, b) => a - b)
                .join(", ") || "unavailable"}
            </p>
            {d.markdown
              ?.split("## Source references")
              .at(1)
              ?.split("\n")
              .filter((l) => l.startsWith("- [S"))
              .map((l, i) => (
                <p key={i}>{l.replace(/^- \[S\d+\] /, "")}</p>
              ))}
          </details>
        ))}
      </section>
      {trace.providerCalls.length > 0 && (
        <section>
          <h2>Review steps</h2>
          <p>
            {trace.providerCalls.map((c) => c.role).join(" → ") ||
              "Review history is kept in the original run file."}
          </p>
        </section>
      )}
    </div>
  );
}

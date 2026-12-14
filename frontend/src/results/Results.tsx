import { DocumentReader, openOriginalGuide } from "./DocumentReader";
import { drafts, questions, plain, restore, type Answers } from "./guidance";
import { analyzeTopics, type TopicAnalysis, type TopicOption } from "./topics";
import {
  addPoint,
  addSection,
  buildOutline,
  outlineKey,
  removePoint,
  removeSection,
  setPointText,
  setSectionTitle,
  type Outline,
} from "./outline";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  LayoutDashboard,
  Compass,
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
          <a className="brand" href={embedded ? "#home" : "#/"}>
            <Boxes size={29} strokeWidth={1.8} />
            CourseworkAgent
          </a>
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
  "topic" | "overview" | "criteria" | "deliverables" | "plan" | "sources";
const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["topic", "Topic"],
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

export function outlineText(outline: Outline): string {
  return outline.sections
    .map((section, index) => {
      const title = section.title.trim();
      const points = section.points
        .map((point) => point.text.trim())
        .filter(Boolean);
      if (!title && !points.length) return "";
      return (
        `${index + 1}. ${title || "Untitled section"}` +
        (points.length ? "\n" + points.map((point) => "- " + point).join("\n") : "")
      );
    })
    .filter(Boolean)
    .join("\n\n");
}

const icons = {
  overview: LayoutDashboard,
  topic: Compass,
  criteria: ListChecks,
  deliverables: Files,
  plan: MapIcon,
  sources: Library,
};
const routes: Record<Tab, string> = {
  overview: "overview",
  topic: "topic",
  criteria: "feedback",
  deliverables: "drafts",
  plan: "plan",
  sources: "sources",
};
export function readPage(hash: string, run: Run, total: number) {
  const [root, route, child] = hash.split("/");
  const found = TABS.find(([key]) => routes[key] === route)?.[0];
  const tab: Tab =
    root === "#review"
      ? route === "questions"
        ? "criteria"
        : (found ?? "overview")
      : "overview";
  const active =
    tab === "deliverables"
      ? (run.deliverables.find((d) => d.id === child)?.id ?? "")
      : "";
  const index =
    route === "questions" &&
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

type TopicChoice = {
  id: string;
  title: string;
};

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
    const sync = () => {
      setPath(location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [linked]);
  const [answers, reply] = useState<Answers>({});
  const [message, notify] = useState("");
  const [guideNotice, setGuideNotice] = useState("");
  const items = useMemo(() => questions(run), [run]);
  const edited = useMemo(() => drafts(run, answers), [answers, run]);
  const answered = items.filter((q) => answers[q.id]?.trim());
  const topicAnalysis = useMemo(() => analyzeTopics(run), [run]);
  const [topicChoice, setTopicChoice] = useState<TopicChoice | null>(null);
  const [customTopic, setCustomTopic] = useState("");
  const [outlineDraft, setOutlineDraft] = useState<Outline | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outlineApproval, setOutlineApproval] = useState<string | null>(null);
  const original = run.assessment?.verdicts ?? [];
  const issues = original.filter((v) => v.verdict !== "Met");
  const page = readPage(path, run, items.length);
  const { tab, active } = page;
  const parent = parentPage(page);
  function go(next: Tab, doc = "") {
    const child =
      (next === "deliverables" || next === "sources") && doc ? "/" + doc : "";
    const target = "#review/" + routes[next] + child;
    if (linked && location.hash !== target) history.pushState(null, "", target);
    setPath(target);
    window.scrollTo(0, 0);
  }
  function chooseTopic(option: TopicOption) {
    setTopicChoice({ id: option.id, title: option.title });
  }
  function chooseCustom(value: string) {
    setCustomTopic(value);
    const title = value.trim();
    setTopicChoice((current) => {
      if (title) return { id: "custom", title };
      return current?.id === "custom" ? null : current;
    });
  }
  const selectedTopic = topicAnalysis.prescribed
    ? { id: "prescribed", title: topicAnalysis.prescribed.title }
    : topicChoice;
  const draftInputs = active
    ? items.filter((item) => item.document === active)
    : [];
  function openGuide(line = 0) {
    if (openOriginalGuide(run, line)) {
      setGuideNotice("");
      return;
    }
    setGuideNotice(
      "The original file is unavailable in this offline or exported report. Only saved excerpts are available in Sources.",
    );
  }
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
  const approvedCurrent = Boolean(
    selectedTopic &&
      outlineDraft &&
      outlineApproval !== null &&
      outlineApproval === outlineKey(selectedTopic.title, outlineDraft),
  );
  const outlinePlain = outlineDraft ? outlineText(outlineDraft) : "";
  const directionValid = Boolean(
    selectedTopic?.title.trim() &&
      selectedTopic.title.length <= 500 &&
      !/[\r\n]/.test(selectedTopic.title) &&
      outlinePlain.trim() &&
      outlinePlain.length <= 12000,
  );
  async function postReview(
    action: "reassess" | "approved-plan",
    body: unknown,
    consent: string,
    progress: string,
    badRequest: string,
    failure: string,
  ) {
    if (!service || !confirm(consent)) return;
    setBusy(true);
    notify(progress);
    try {
      const res = await fetch(location.pathname, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Review-Action": action,
        },
        body: JSON.stringify(body),
        redirect: "error",
        cache: "no-store",
      });
      if (res.status === 409) {
        notify("A review is already in progress.");
        return;
      }
      if (res.status === 400) {
        notify(badRequest);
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
      notify(failure);
    } finally {
      setBusy(false);
    }
  }
  function review() {
    if (!service) return;
    void postReview(
      "reassess",
      {
        ...packet,
        responses: packet.responses.map(({ id, answer }) => ({ id, answer })),
      },
      "Send the original brief, existing drafts and your replies to " +
        service +
        " for revision and grading? This uses your provider allowance.",
      "The critic, writer and grader are reviewing your answers. This can take several minutes. Keep this tab open.",
      "Check the version and try a smaller batch of replies.",
      "The review could not finish. Your answers are still here. Check the provider connection.",
    );
  }
  function generate() {
    if (!service || !approvedCurrent || !directionValid || !selectedTopic) return;
    void postReview(
      "approved-plan",
      {
        version: 1,
        runId: run.trace.runId,
        approved: true,
        topic: selectedTopic.title.trim(),
        outline: outlinePlain,
      },
      "The original guide, chosen topic and outline will be sent to " +
        service +
        " for up to 5 model calls. Continue?",
      "The planner, writer, critic, reviser and grader are creating a fresh version. This can take several minutes. Keep this tab open.",
      "The approved topic or outline no longer matches this version. Review and approve it again.",
      "Generation could not finish. Your approved outline is still here. Check the provider connection.",
    );
  }
  const generateAction = service && approvedCurrent && (
    <button
      className="primary"
      disabled={busy || !directionValid}
      onClick={generate}
    >
      Review and generate
    </button>
  );
  const replyActions = (
    <>
      <h2>{service ? "Optional reassessment" : "Save your progress"}</h2>
      <p>
        {service
          ? "If you add optional evidence or draft details, a revision and new assessment can use them. Blank replies are ignored."
          : "Offline mode. Save optional replies for the revision and grading agents. No replies are sent automatically."}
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
    const deduped: string[] = [];
    for (const l of labels) {
      const prev = deduped[deduped.length - 1];
      if (
        prev !== undefined &&
        lines.has(l) &&
        lines.has(prev) &&
        lines.get(l) === lines.get(prev)
      )
        continue;
      deduped.push(l);
    }
    return deduped.map((l) => {
      const doc = run.deliverables.find((d) => d.id === l);
      return doc ? (
        <button key={l} onClick={() => go("deliverables", l)}>
          {doc.title}
        </button>
      ) : lines.has(l) ? (
        <button
          type="button"
          className="rs-chip rs-chip-link"
          key={l}
          onClick={() => openGuide(lines.get(l) ?? 0)}
        >
          {run.trace.sourceName || "Instructions"} · line {lines.get(l)}
        </button>
      ) : null;
    });
  }
  if (linked && (!path || path === "#home" || path === "#/"))
    return (
      <div className="guided project-home">
        <section className="guide-hero">
          <div className="orbit" aria-hidden="true">
            <span>
              <Library size={48} />
            </span>
          </div>
          <small>PRIVATE WORKSPACE</small>
          <h1>Your coursework</h1>
          <p>
            Pick up where you left off or explore the original instructions.
          </p>
        </section>
        <section>
          <small>Current project</small>
          <h2>
            <button
              type="button"
              className="rs-linkbutton"
              onClick={() => openGuide()}
            >
              {run.trace.sourceName || "Saved coursework review"}
            </button>
          </h2>
          <p>
            {run.deliverables.length} drafts · {original.length} criteria
          </p>
          <div className="rs-actions">
            <button className="primary" onClick={() => go("overview")}>
              Open project <ChevronRight size={16} />
            </button>
            <button type="button" onClick={() => openGuide()}>
              <FileText size={16} /> Read instructions
            </button>
          </div>
          {guideNotice && <p role="status">{guideNotice}</p>}
          {busy && <p role="status">{message}</p>}
        </section>
      </div>
    );
  return (
    <div className="guided">
      <div className="guide-bar">
        {tab !== "overview" ? (
          <button className="parent-link" onClick={() => go(parent)}>
            <ArrowLeft size={16} />
            Back to {sectionName(parent)}
          </button>
        ) : linked ? (
          <a href="#home" className="parent-link">
            <ArrowLeft size={16} /> Back to Home
          </a>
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
      {guideNotice && (
        <p className="rs-note" role="status">
          {guideNotice}
        </p>
      )}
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
      {busy && tab !== "criteria" && <p role="status">{message}</p>}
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
                    " criteria need work. Choose a direction, then inspect the feedback only if you want to respond."
                  : "Choose a direction or check your drafts."}
              </p>
              <div className="rs-actions">
                <button className="primary" onClick={() => go("topic")}>
                  Choose topic
                </button>
                <button onClick={() => go("deliverables")}>Read drafts</button>
              </div>
            </section>
            <div className="guide-grid">
              <section>
                <h2>Needs attention</h2>
                {issues.map((v) => (
                  <button
                    key={v.id}
                    className="guide-task"
                    onClick={() => go("criteria")}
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
                      <small>View document · Previous version</small>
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
        {tab === "topic" && (
          <>
            <TopicSelection
              analysis={topicAnalysis}
              selected={selectedTopic}
              custom={customTopic}
              onSelect={chooseTopic}
              onCustom={chooseCustom}
              chips={chips}
            />
            {selectedTopic &&
              (outlineDraft && outlineOpen ? (
                <OutlineEditor
                  outline={outlineDraft}
                  topic={selectedTopic.title}
                  criteria={
                    run.plan?.criteria.length
                      ? run.plan.criteria.map((c) => ({
                          id: c.id,
                          title: c.title,
                        }))
                      : original.map((v) => ({ id: v.id, title: v.criterion }))
                  }
                  deliverables={
                    run.plan?.deliverables.map((d) => ({
                      id: d.id,
                      title: d.title,
                    })) ?? []
                  }
                  approved={
                    outlineApproval !== null &&
                    outlineApproval ===
                      outlineKey(selectedTopic.title, outlineDraft)
                  }
                  stale={
                    outlineApproval !== null &&
                    outlineApproval !==
                      outlineKey(selectedTopic.title, outlineDraft)
                  }
                  onChange={setOutlineDraft}
                  onApprove={() =>
                    setOutlineApproval(
                      outlineKey(selectedTopic.title, outlineDraft),
                    )
                  }
                  onBack={() => setOutlineOpen(false)}
                  generation={generateAction}
                />
              ) : (
                <div className="rs-actions outline-start">
                  <button
                    className="primary"
                    onClick={() => {
                      if (!outlineDraft)
                        setOutlineDraft(
                          buildOutline(run, selectedTopic.title),
                        );
                      setOutlineOpen(true);
                    }}
                  >
                    {outlineDraft ? "Continue outline" : "Create outline"}
                  </button>
                  {outlineDraft &&
                    outlineApproval !== null &&
                    outlineApproval ===
                      outlineKey(selectedTopic.title, outlineDraft) && (
                      <span className="pill outline-approved" role="status">
                        Outline approved
                      </span>
                    )}
                  {generateAction}
                </div>
              ))}
          </>
        )}
        {tab === "deliverables" && !active && (
          <section>
            <div className="section-intro">
              <div>
                <h1>Drafts</h1>
                <p>
                  Open a document to read, add optional details or download a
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
                    <span className="prev-badge">Previous version</span>
                    <span>
                      {slides
                        ? slides.slides.length + " slides"
                        : d.words.toLocaleString() + " words"}
                      {d.missing > 0
                        ? " · " + d.missing + " optional details"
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
        {tab === "criteria" && (
          <Criteria
            run={run}
            chips={chips}
            answers={answers}
            disabled={busy}
            onAnswer={(id, value) => {
              reply({ ...answers, [id]: value });
              notify("");
            }}
            actions={
              items.length ? (
                <section className="guide-chat reply-tools">
                  {replyActions}
                </section>
              ) : null
            }
          />
        )}
        {tab === "deliverables" && active && (
          <>
            {draftInputs.length > 0 && (
              <details className="draft-inputs">
                <summary>
                  <span>
                    Optional details for this draft
                    <small>
                      {draftInputs.length}{" "}
                      {draftInputs.length === 1 ? "field" : "fields"} · expand
                      to edit; blank details are left out
                    </small>
                  </span>
                </summary>
                <p>
                  Add only information you can verify. Your wording appears in
                  the preview immediately; blank details are left out.
                </p>
                {draftInputs.map((item) => (
                  <label key={item.id}>
                    <span>{plain(item.section)}</span>
                    <small>{item.prompt}</small>
                    <textarea
                      disabled={busy}
                      maxLength={6000}
                      value={answers[item.id] ?? ""}
                      onChange={(event) => {
                        reply({ ...answers, [item.id]: event.target.value });
                        notify("");
                      }}
                    />
                  </label>
                ))}
              </details>
            )}
            <Deliverables
              run={{ ...run, deliverables: edited }}
              active={active}
              onSelect={(id) => go("deliverables", id)}
              chips={chips}
            />
          </>
        )}
        {tab === "plan" && <PlanView run={run} chips={chips} />}
        {tab === "sources" && <DocumentReader run={run} />}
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

function TopicSelection({
  analysis,
  selected,
  custom,
  onSelect,
  onCustom,
  chips,
}: {
  analysis: TopicAnalysis;
  selected: TopicChoice | null;
  custom: string;
  onSelect: (option: TopicOption) => void;
  onCustom: (value: string) => void;
  chips: (labels: string[]) => React.ReactNode;
}) {
  const coverage = analysis.coverage;
  const coverageText =
    coverage.mode === "full" && coverage.chunksTotal !== null
      ? `All ${coverage.chunksTotal} sections were read. ${coverage.passages} saved passages support these suggestions.`
      : coverage.mode === "partial"
        ? `Only ${coverage.chunksRead ?? "some"} of ${coverage.chunksTotal ?? "the"} sections were read. Suggestions may miss instructions in unread sections.`
        : `Coverage was not recorded. ${coverage.passages} saved passages are available.`;
  return (
    <div className="topic-flow">
      <div className="section-intro">
        <div>
          <h1>Choose your topic</h1>
          <p>
            These directions are derived from the supplied instructions. There
            is no questionnaire; inspect a source whenever you want to check
            the wording.
          </p>
        </div>
        {selected && (
          <span className="pill" role="status">
            Topic selected
          </span>
        )}
      </div>

      <section className="topic-context" aria-label="What was read">
        <article>
          <small>BRIEF COVERAGE</small>
          <h2>
            {coverage.mode === "full"
              ? "Full brief read"
              : coverage.mode === "partial"
                ? "Partial coverage"
                : "Coverage unknown"}
          </h2>
          <p>{coverageText}</p>
        </article>
        <article className={analysis.rubric.found ? "" : "missing-rubric"}>
          <small>MARKING SCHEME</small>
          <h2>{analysis.rubric.found ? "Rubric evidence found" : "Rubric missing"}</h2>
          <p>{analysis.rubric.message}</p>
          {analysis.rubric.sources.length > 0 && (
            <div className="rs-evidence">{chips(analysis.rubric.sources)}</div>
          )}
        </article>
      </section>

      {analysis.question && !analysis.prescribed && (
        <section className="research-question">
          <small>STATED RESEARCH QUESTION</small>
          <p>{analysis.question.text}</p>
          <div className="rs-evidence">{chips(analysis.question.sources)}</div>
        </section>
      )}

      {analysis.prescribed ? (
        <section className="prescribed-topic">
          <small>FIXED BY THE BRIEF</small>
          <h2>{analysis.prescribed.title}</h2>
          <p>
            The instructions prescribe this topic, so alternative and custom
            suggestions are not offered. Check the linked passage before
            continuing.
          </p>
          <div className="rs-evidence">
            {chips(analysis.prescribed.sources)}
          </div>
        </section>
      ) : (
        <section className="topic-options">
          <div className="section-intro compact">
            <div>
              <h2>Suggested directions</h2>
              <p>
                Pick a source-linked direction or write a custom topic allowed
                by the brief.
              </p>
            </div>
          </div>
          {analysis.options.length < 2 && (
            <p className="rs-note">
              {analysis.options.length
                ? "Only one source-linked direction was found. No alternatives were invented."
                : "No selectable topic examples were found in the saved passages. No alternatives were invented."}
            </p>
          )}
          <div className="topic-grid">
            {analysis.options.map((option) => {
              const recommended = option.id === analysis.recommendedId;
              const active = selected?.id === option.id;
              return (
                <article
                  key={option.id}
                  className={
                    "topic-card" +
                    (active ? " selected" : "") +
                    (recommended ? " recommended" : "")
                  }
                >
                  <button
                    type="button"
                    className="topic-select"
                    aria-pressed={active}
                    onClick={() => onSelect(option)}
                  >
                    <small>{recommended ? "Recommended" : "Topic option"}</small>
                    <strong>{option.title}</strong>
                    <span>
                      {option.origin === "example"
                        ? "Example focus"
                        : option.origin === "research"
                          ? "Research question"
                          : "Stated topic"}
                    </span>
                  </button>
                  <p>
                    <strong>
                      {recommended ? "Why it fits: " : "Source fit: "}
                    </strong>
                    {option.reason}
                  </p>
                  {option.sources.length > 0 && (
                    <div className="rs-evidence">{chips(option.sources)}</div>
                  )}
                </article>
              );
            })}
            <article
              className={
                "topic-card custom-topic" +
                (selected?.id === "custom" ? " selected" : "")
              }
            >
              <label>
                Custom topic
                <input
                  type="text"
                  value={custom}
                  maxLength={240}
                  placeholder="Write your own focused topic"
                  onChange={(event) => onCustom(event.target.value)}
                />
              </label>
              <p>
                Your own direction is selected as you type. Check that the
                instructions permit a custom focus.
              </p>
            </article>
          </div>
        </section>
      )}

      {selected && (
        <aside className="topic-selection" aria-live="polite">
          <small>SELECTED DIRECTION</small>
          <strong>{selected.title}</strong>
          <span>
            {selected.id === "prescribed"
              ? "Fixed by the supplied brief."
              : "Kept in this workspace while you inspect Sources and return."}
          </span>
        </aside>
      )}
    </div>
  );
}

function OutlineEditor({
  outline,
  topic,
  criteria,
  deliverables,
  approved,
  stale,
  onChange,
  onApprove,
  onBack,
  generation,
}: {
  outline: Outline;
  topic: string;
  criteria: { id: string; title: string }[];
  deliverables: { id: string; title: string }[];
  approved: boolean;
  stale: boolean;
  onChange: (outline: Outline) => void;
  onApprove: () => void;
  onBack: () => void;
  generation?: React.ReactNode;
}) {
  const topicChanged = outline.topic !== topic;
  return (
    <section className="outline-editor" aria-label="Outline editor">
      <div className="section-intro compact">
        <div>
          <h2>Your outline</h2>
          <p>
            Built in this browser from your chosen topic and the deliverables
            and criteria in the supplied plan. Edit every part freely; nothing
            is generated and no facts are added.
          </p>
        </div>
        {approved && (
          <span className="pill outline-approved" role="status">
            Approved
          </span>
        )}
      </div>
      <p className="outline-topic">
        <small>TOPIC</small>
        <strong>{outline.topic}</strong>
      </p>
      {topicChanged && (
        <p className="rs-note" role="alert">
          The selected topic changed since this outline was created. Any
          approval no longer applies; review the outline against the new topic.
        </p>
      )}
      {stale && !topicChanged && (
        <p className="rs-note" role="status">
          The outline changed since it was approved. Review it and approve
          again.
        </p>
      )}
      {(deliverables.length > 0 || criteria.length > 0) && (
        <details className="outline-reference">
          <summary>Required deliverables and criteria</summary>
          {deliverables.length > 0 && (
            <>
              <h3>Deliverables</h3>
              <ul>
                {deliverables.map((item) => (
                  <li key={item.id}>{plain(item.title)}</li>
                ))}
              </ul>
            </>
          )}
          {criteria.length > 0 && (
            <>
              <h3>Criteria</h3>
              <ul>
                {criteria.map((item) => (
                  <li key={item.id}>{plain(item.title)}</li>
                ))}
              </ul>
            </>
          )}
        </details>
      )}
      {outline.sections.map((section, index) => (
        <article key={section.key} className="outline-section">
          <div className="outline-section-head">
            <label>
              <span>Section {index + 1} title</span>
              <input
                type="text"
                value={section.title}
                maxLength={240}
                placeholder="Section title"
                onChange={(event) =>
                  onChange(
                    setSectionTitle(outline, section.key, event.target.value),
                  )
                }
              />
            </label>
            {outline.sections.length > 1 && (
              <button
                type="button"
                className="outline-remove"
                aria-label={"Remove section " + (index + 1)}
                onClick={() => onChange(removeSection(outline, section.key))}
              >
                Remove
              </button>
            )}
          </div>
          {section.deliverableId && (
            <small className="outline-linked">
              Linked to deliverable {section.deliverableId}
            </small>
          )}
          <ol className="outline-points">
            {section.points.map((point, pointIndex) => (
              <li key={point.key}>
                <label>
                  <span className="sr-only">
                    Point {pointIndex + 1} of section {index + 1}
                  </span>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={point.text}
                    placeholder="Add your own point"
                    onChange={(event) =>
                      onChange(
                        setPointText(
                          outline,
                          section.key,
                          point.key,
                          event.target.value,
                        ),
                      )
                    }
                  />
                </label>
                {section.points.length > 1 && (
                  <button
                    type="button"
                    className="outline-remove"
                    aria-label={
                      "Remove point " + (pointIndex + 1) + " of section " + (index + 1)
                    }
                    onClick={() =>
                      onChange(removePoint(outline, section.key, point.key))
                    }
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="outline-add"
            onClick={() => onChange(addPoint(outline, section.key))}
          >
            Add point
          </button>
        </article>
      ))}
      <div className="rs-actions">
        <button type="button" onClick={() => onChange(addSection(outline))}>
          Add section
        </button>
        <button type="button" className="primary" onClick={onApprove}>
          {approved ? "Approved" : stale ? "Approve again" : "Approve outline"}
        </button>
        {generation}
        <button type="button" onClick={onBack}>
          <ArrowLeft size={16} />
          Back to topic selection
        </button>
      </div>
    </section>
  );
}

function Criteria({
  run,
  chips,
  answers,
  disabled,
  onAnswer,
  actions,
}: {
  run: Run;
  chips: (labels: string[]) => React.ReactNode;
  answers: Answers;
  disabled: boolean;
  onAnswer: (id: string, value: string) => void;
  actions: React.ReactNode;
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
            ? chips(run.assessment.weightSources)
            : ""}
          . They are context only; no marks are given.
        </p>
      )}
      {shown.map((r) => {
        const replyId = "criterion-" + r.id;
        return (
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
              <label className="inline-reply">
                Optional response for reassessment
                <textarea
                  disabled={disabled}
                  maxLength={6000}
                  value={answers[replyId] ?? ""}
                  placeholder="Add evidence or a correction. Leave blank to skip."
                  onChange={(event) => onAnswer(replyId, event.target.value)}
                />
              </label>
            )}
          </article>
        );
      })}
      {!shown.length && (
        <p className="rs-fine">No criteria match this filter.</p>
      )}
      {actions}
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
            {d.words.toLocaleString()} words · Working draft ·{" "}
            <span className="prev-badge">Previous version</span>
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

function PlanView({
  run,
  chips,
}: {
  run: Run;
  chips: (ids: string[]) => React.ReactNode;
}) {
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
              <div className="rs-evidence">{chips(item.sources)}</div>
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

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Boxes, ChevronLeft, ChevronRight, Download, FileText } from "lucide-react";
import { MAX_RESULTS_BYTES, VERDICTS, parseRunText, type Deliverable, type Run, type Verdict } from "./schema";
import { RenderBlocks, headingId, outline, parseMarkdown, plainText, splitSlides, type Indexed } from "./markdown";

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
  error instanceof Error && !(error instanceof TypeError) ? error.message : "The results could not be loaded.";

function initial(route: ResultsRoute): State {
  if (route.kind === "token") return { phase: "loading" };
  if (route.kind === "invalid") return { phase: "error", message: "This results link is not valid." };
  if (route.kind === "picker") return { phase: "empty" };
  try {
    return { phase: "ready", run: parseRunText(route.text), source: "Embedded report" };
  } catch (error) {
    return { phase: "error", message: problem(error) };
  }
}

const short = (hash: string) => hash.slice(0, 12);
const safeName = (name: string, fallback: string) => (/^[A-Za-z0-9._-]{1,100}$/.test(name) ? name : fallback);

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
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

const STATUS_TEXT = {
  complete: "Every planned deliverable was produced and every planned criterion was assessed.",
  incomplete: "The run finished, but at least one planned deliverable or criterion is missing. See the unresolved gaps.",
  failed: "The run stopped before it finished. Anything shown below is partial.",
} as const;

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
        if (Number(response.headers.get("content-length") ?? 0) > MAX_RESULTS_BYTES)
          throw new Error("This results file is too large.");
        const run = parseRunText(await response.text());
        if (!controller.signal.aborted) setState({ phase: "ready", run, source: "Private link" });
      } catch (error) {
        if (!controller.signal.aborted) setState({ phase: "error", message: problem(error) });
      }
    })();
    return () => controller.abort();
  }, [token]);

  async function openFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_RESULTS_BYTES) return setState({ phase: "error", message: "This results file is too large." });
    try {
      setState({ phase: "ready", run: parseRunText(await file.text()), source: file.name });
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
            source={state.source}
            onReset={embedded ? undefined : () => setState({ phase: "empty" })}
          />
        ) : (
          <section className="rs-open">
            <h1>Results report</h1>
            {state.phase === "loading" && <p aria-live="polite">Loading results…</p>}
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
                <small>It opens in this browser tab. Nothing is uploaded.</small>
              </label>
            )}
          </section>
        )}
      </main>
    </>
  );
}

type Tab = "overview" | "criteria" | "deliverables" | "plan" | "sources";
const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["criteria", "Criteria"],
  ["deliverables", "Deliverables"],
  ["plan", "Plan"],
  ["sources", "Sources and trace"],
];

export function gapsOf(run: Run): string[] {
  const gaps: string[] = [];
  const { assessment: a, trace } = run;
  if (!a) gaps.push("No formative assessment was produced.");
  const notEvaluated = new Set([...(a?.notEvaluated ?? []), ...(run.plan?.dropped ?? [])]);
  notEvaluated.forEach((item) => gaps.push(`Not evaluated (over the planning limits): ${item}`));
  for (const d of run.deliverables) {
    if (d.markdown === null) gaps.push(`${d.id} ${d.title}: no content was produced.`);
    for (const check of d.checks) if (d.markdown !== null) gaps.push(`${d.id} ${d.title}: ${check}`);
  }
  for (const v of a?.verdicts ?? []) {
    if (v.verdict !== "Met")
      gaps.push(
        `${v.id} ${v.verdict}: ${v.criterion}` +
          (v.verdict === "Cannot judge" ? " (the evidence did not allow a judgement)" : ""),
      );
    if (v.verdict !== "Cannot judge" && !v.evidence.length)
      gaps.push(`${v.id}: a verdict was given without cited evidence.`);
  }
  if (trace.coverage?.mode === "partial")
    gaps.push(`Only part of the brief was read (${trace.coverage.chunksRead} of ${trace.coverage.chunksTotal} sections).`);
  trace.warnings.forEach((w) => gaps.push(`Warning: ${w}`));
  return gaps;
}

function Report({ run, source, onReset }: { run: Run; source: string; onReset?: () => void }) {
  const [tab, setTab] = useState<Tab>("overview");
  const [active, setActive] = useState(run.deliverables[0]?.id ?? "");
  const gaps = useMemo(() => gapsOf(run), [run]);
  const lines = useMemo(() => new Map(run.trace.evidence.map((e) => [e.label, e.line])), [run]);
  const a = run.assessment;
  const counts = VERDICTS.map((verdict) => ({
    verdict,
    n: a?.verdicts.filter((v) => v.verdict === verdict).length ?? 0,
  }));

  function openDeliverable(id: string) {
    setActive(id);
    setTab("deliverables");
  }
  function chips(labels: string[]) {
    return labels.map((label) =>
      label.startsWith("D") ? (
        <button key={label} className="rs-chip rs-chip-link" onClick={() => openDeliverable(label)}>
          {label}
        </button>
      ) : (
        <span key={label} className="rs-chip" title="Line in the original brief">
          {label}
          {lines.has(label) ? ` · line ${lines.get(label)}` : ""}
        </span>
      ),
    );
  }

  return (
    <div className="rs-report">
      <div className="heading">
        <div>
          <h1>Results report</h1>
          <p className="rs-source">{source}</p>
        </div>
        {onReset && <button onClick={onReset}>Open another file</button>}
      </div>

      <div className="rs-cards">
        <section className={"rs-card rs-exec s-" + run.status} aria-label="Run status">
          <small>Run status (execution)</small>
          <strong className="rs-status">{run.status}</strong>
          <p>{STATUS_TEXT[run.status]}</p>
          <p className="rs-fine">This describes whether the pipeline finished. It is not a judgement of quality.</p>
          {run.error && <p role="alert">{run.error}</p>}
        </section>
        <section className="rs-card rs-assess" aria-label="Formative assessment">
          <small>Formative assessment (no marks)</small>
          {a ? (
            <>
              <div className="rs-counts">
                {counts.map(({ verdict, n }) => (
                  <span key={verdict} className={"rs-count " + VERDICT_CLASS[verdict]}>
                    <b>{n}</b>
                    {verdict}
                  </span>
                ))}
              </div>
              <p className="rs-fine">
                Verdicts per criterion. No mark or grade is given
                {a.weightsInBrief ? ", even though the brief states weights (shown as context only)" : ""}.
              </p>
            </>
          ) : (
            <p>No assessment was produced.</p>
          )}
        </section>
        <section className={"rs-card rs-gaps" + (gaps.length ? " has-gaps" : "")} aria-label="Unresolved gaps">
          <small>Unresolved gaps</small>
          <strong className="rs-status">{gaps.length}</strong>
          <p>
            {gaps.length
              ? "Items that need attention before relying on this work."
              : "None were recorded by the automated checks. Review the work yourself."}
          </p>
        </section>
      </div>

      <div className="rs-tabs" role="tablist" aria-label="Report sections">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            id={"tab-" + id}
            aria-selected={tab === id}
            aria-controls="rs-panel"
            className={tab === id ? "on" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="rs-panel" role="tabpanel" aria-labelledby={"tab-" + tab} className="rs-panel">
        {tab === "overview" && (
          <Overview run={run} gaps={gaps} onGoto={setTab} />
        )}
        {tab === "criteria" && <Criteria run={run} chips={chips} />}
        {tab === "deliverables" && (
          <Deliverables run={run} active={active} onSelect={setActive} chips={chips} />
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

function Overview({ run, gaps, onGoto }: { run: Run; gaps: string[]; onGoto: (tab: Tab) => void }) {
  const a = run.assessment;
  return (
    <div className="rs-stack">
      <section>
        <h2>Unresolved gaps</h2>
        <List items={gaps} empty="No gaps were recorded by the automated checks." />
      </section>
      {a && (
        <>
          <section>
            <h2>Overall formative feedback</h2>
            {a.overall ? <p className="rs-prose">{a.overall}</p> : <p className="rs-fine">No overall feedback was returned.</p>}
          </section>
          <section>
            <h2>Next steps</h2>
            <List items={a.nextSteps} empty="No next steps were returned." />
          </section>
          <section>
            <h2>Assumptions to confirm</h2>
            {a.assumptions.length ? (
              <ul>
                {a.assumptions.map((item) => (
                  <li key={item.id}>
                    <b>{item.id}</b> {item.title}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rs-fine">The planner recorded no assumptions.</p>
            )}
          </section>
          {a.optionalGuidance.length > 0 && (
            <section>
              <h2>Optional guidance (not assessed)</h2>
              <ul>
                {a.optionalGuidance.map((item) => (
                  <li key={item.id}>
                    <b>{item.id}</b> {item.title}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2>Assessment document</h2>
            <button onClick={() => save("formative-assessment.md", a.markdown)} disabled={!a.markdown}>
              <Download size={16} />
              Download assessment (Markdown)
            </button>
          </section>
        </>
      )}
      <p className="rs-fine">
        See <button className="rs-linkbutton" onClick={() => onGoto("deliverables")}>Deliverables</button> for the work itself.
      </p>
    </div>
  );
}

function Criteria({ run, chips }: { run: Run; chips: (labels: string[]) => React.ReactNode }) {
  const [filter, setFilter] = useState<"all" | Verdict>("all");
  const rows = run.assessment?.verdicts ?? [];
  if (!run.assessment) return <p>No assessment was produced.</p>;
  const shown = rows.filter((r) => filter === "all" || r.verdict === filter);
  return (
    <div className="rs-stack">
      <div className="rs-filter" role="group" aria-label="Filter by verdict">
        {(["all", ...VERDICTS] as const).map((v) => (
          <button key={v} className={filter === v ? "on" : ""} aria-pressed={filter === v} onClick={() => setFilter(v)}>
            {v === "all" ? "All" : v}
          </button>
        ))}
      </div>
      {run.assessment.weightsInBrief && (
        <p className="rs-note">
          The brief states weights or marks
          {run.assessment.weightSources.length ? ` (${run.assessment.weightSources.join(", ")})` : ""}. They are context only; no
          marks are given.
        </p>
      )}
      {shown.map((r) => (
        <article key={r.id} className="rs-criterion">
          <div className="rs-criterion-head">
            <b>{r.id}</b>
            <span className={"rs-verdict " + VERDICT_CLASS[r.verdict]}>{r.verdict}</span>
          </div>
          <p className="rs-prose">{r.criterion}</p>
          <div className="rs-evidence">
            <small>Evidence</small>
            {r.evidence.length ? chips(r.evidence) : <span className="rs-fine">none cited</span>}
          </div>
          {r.comment && <p className="rs-comment">{r.comment}</p>}
        </article>
      ))}
      {!shown.length && <p className="rs-fine">No criteria match this filter.</p>}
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
  const current = run.deliverables.find((d) => d.id === active) ?? run.deliverables[0];
  return (
    <div className="rs-deliverables">
      <nav className="rs-dlist" aria-label="Deliverables">
        {run.deliverables.map((d) => (
          <button key={d.id} className={d.id === current.id ? "on" : ""} aria-current={d.id === current.id} onClick={() => onSelect(d.id)}>
            <b>{d.id}</b>
            <span>{d.title}</span>
            {d.markdown === null && <small>Not produced</small>}
          </button>
        ))}
      </nav>
      <DeliverableView key={current.id} d={current} chips={chips} />
    </div>
  );
}

function DeliverableView({ d, chips }: { d: Deliverable; chips: (labels: string[]) => React.ReactNode }) {
  const [raw, setRaw] = useState(false);
  const blocks = useMemo(() => (d.markdown === null ? null : parseMarkdown(d.markdown)), [d.markdown]);
  const deck = useMemo(() => (blocks ? splitSlides(blocks) : null), [blocks]);
  const headings = useMemo(() => (blocks ? outline(blocks) : []), [blocks]);
  const prefix = "md-" + d.id;
  return (
    <article className="rs-doc">
      <div className="rs-doc-head">
        <div>
          <h3>{d.title}</h3>
          <p className="rs-fine">
            {d.id} · {d.words.toLocaleString()} words · {d.filename}
            {d.sha256 && (
              <>
                {" "}
                · SHA-256 <code title={d.sha256}>{short(d.sha256)}</code>
              </>
            )}
          </p>
        </div>
        {d.markdown !== null && (
          <div className="rs-actions">
            <button onClick={() => setRaw(!raw)} aria-pressed={raw}>
              {raw ? "Rendered view" : "Markdown source"}
            </button>
            <button onClick={() => save(safeName(d.filename, d.id.toLowerCase() + ".md"), d.markdown as string)}>
              <Download size={16} />
              Download Markdown
            </button>
          </div>
        )}
      </div>
      <div className="rs-evidence">
        <small>Cited sources</small>
        {d.citations.length ? chips(d.citations) : <span className="rs-fine">none</span>}
      </div>
      {d.checks.length > 0 && (
        <div className="rs-note" role="note">
          <b>Automated checks</b>
          <List items={d.checks} />
        </div>
      )}
      {blocks === null ? (
        <p className="rs-empty">No content was produced for this deliverable.</p>
      ) : raw ? (
        <pre className="md-code rs-raw" tabIndex={0}>
          <code>{d.markdown}</code>
        </pre>
      ) : deck ? (
        <Deck deck={deck} prefix={prefix} />
      ) : (
        <>
          {headings.length > 1 && (
            <nav className="rs-outline" aria-label="Sections">
              {headings.map((h) => (
                <button
                  key={h.index}
                  style={{ paddingLeft: 8 + (h.level - 1) * 14 }}
                  onClick={() => document.getElementById(headingId(prefix, h.index))?.scrollIntoView({ block: "start" })}
                >
                  {h.text}
                </button>
              ))}
            </nav>
          )}
          <div className="md">
            <RenderBlocks blocks={blocks} prefix={prefix} />
          </div>
        </>
      )}
    </article>
  );
}

function Extra({ items, prefix, label }: { items: Indexed[]; prefix: string; label: string }) {
  if (!items.length) return null;
  const heads = items.flatMap(({ block }) => (block.t === "heading" ? [plainText(block.text)] : []));
  return (
    <details className="rs-extra" open={label === "Before the slides"}>
      <summary>
        {label}
        {heads.length ? `: ${heads.slice(0, 3).join(", ")}${heads.length > 3 ? ", …" : ""}` : ""}
      </summary>
      <div className="md">
        <RenderBlocks blocks={items.map((i) => i.block)} prefix={prefix} />
      </div>
    </details>
  );
}

function Deck({ deck, prefix }: { deck: NonNullable<ReturnType<typeof splitSlides>>; prefix: string }) {
  const slides = deck.slides;
  const [n, setN] = useState(0);
  const go = (to: number) => setN(Math.max(0, Math.min(slides.length - 1, to)));
  const slide = slides[n];
  return (
    <>
    <Extra items={deck.before} prefix={`${prefix}-pre`} label="Before the slides" />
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
        <button onClick={() => go(n - 1)} disabled={n === 0} aria-label="Previous slide">
          <ChevronLeft size={18} />
        </button>
        <span aria-live="polite">
          Slide {n + 1} of {slides.length}
        </span>
        <button onClick={() => go(n + 1)} disabled={n === slides.length - 1} aria-label="Next slide">
          <ChevronRight size={18} />
        </button>
      </div>
      <section className="rs-slide md" aria-label={slide.title}>
        <RenderBlocks blocks={slide.blocks.map((b) => b.block)} prefix={`${prefix}-s${n}`} />
      </section>
      <ol className="rs-slidelist">
        {slides.map((s, i) => (
          <li key={i}>
            <button className={i === n ? "on" : ""} aria-current={i === n} onClick={() => go(i)}>
              {s.title}
            </button>
          </li>
        ))}
      </ol>
    </div>
    <Extra items={deck.after} prefix={`${prefix}-post`} label="After the slides" />
    </>
  );
}

function PlanView({ run }: { run: Run }) {
  const plan = run.plan;
  if (!plan) return <p>No plan was recorded.</p>;
  const group = (title: string, items: typeof plan.deliverables, empty: string) => (
    <section>
      <h2>{title}</h2>
      {items.length ? (
        items.map((item) => (
          <article key={item.id} className="rs-plan-item">
            <p>
              <b>{item.id}</b> {item.title}
            </p>
            {item.description && <p className="rs-prose">{item.description}</p>}
            {item.sources.length > 0 && <p className="rs-fine">Sources: {item.sources.join(", ")}</p>}
          </article>
        ))
      ) : (
        <p className="rs-fine">{empty}</p>
      )}
    </section>
  );
  return (
    <div className="rs-stack">
      {group("Planned deliverables", plan.deliverables, "None.")}
      {group("Criteria", plan.criteria, "None.")}
      {group("Assumptions", plan.assumptions, "The planner recorded no assumptions.")}
      {group("Optional guidance", plan.optional, "None.")}
      <section>
        <h2>Not planned (over the limits)</h2>
        <List items={plan.dropped} empty="Nothing was dropped." />
      </section>
    </div>
  );
}

function Sources({ run }: { run: Run }) {
  const { trace } = run;
  const citedBy = (label: string) => run.deliverables.filter((d) => d.citations.includes(label)).map((d) => d.id);
  const usedBy = (label: string) =>
    Object.entries(trace.roleEvidence)
      .filter(([, labels]) => labels.includes(label))
      .map(([role]) => role);
  const tools = new Map<string, number>();
  trace.toolCalls.forEach((c) => tools.set(c.tool, (tools.get(c.tool) ?? 0) + 1));
  const cov = trace.coverage;
  return (
    <div className="rs-stack">
      <section>
        <h2>Source coverage</h2>
        {cov ? (
          <>
            <p>
              {cov.mode === "full" ? "The whole brief was read." : "Only part of the brief was read."} {cov.chunksRead} of{" "}
              {cov.chunksTotal} sections.
            </p>
            <div className="rs-bar" aria-hidden="true">
              <span style={{ width: `${cov.chunksTotal ? Math.min(100, (cov.chunksRead / cov.chunksTotal) * 100) : 0}%` }} />
            </div>
          </>
        ) : (
          <p className="rs-fine">No coverage was recorded.</p>
        )}
        {trace.sourceSha256 && (
          <p className="rs-fine">
            Brief SHA-256 <code>{trace.sourceSha256}</code>
          </p>
        )}
        {trace.runId && <p className="rs-fine">Run {trace.runId}</p>}
      </section>
      <section>
        <h2>Source citations</h2>
        {trace.evidence.length ? (
          <div className="md-table" role="region" aria-label="Source citations" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Brief line</th>
                  <th>Cited in</th>
                  <th>Seen by</th>
                </tr>
              </thead>
              <tbody>
                {trace.evidence.map((e) => (
                  <tr key={e.label}>
                    <td>{e.label}</td>
                    <td>{e.line}</td>
                    <td>{citedBy(e.label).join(", ") || "-"}</td>
                    <td>{usedBy(e.label).join(", ") || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rs-fine">No sources were recorded.</p>
        )}
      </section>
      <section>
        <h2>Tools and model calls</h2>
        <p>
          {[...tools].map(([tool, n]) => `${tool} ×${n}`).join(", ") || "No tool calls were recorded."}
        </p>
        {trace.providerCalls.length > 0 && (
          <div className="md-table" role="region" aria-label="Model calls" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Prompt characters</th>
                  <th>Output characters</th>
                  <th>Prompt hash</th>
                  <th>Output hash</th>
                </tr>
              </thead>
              <tbody>
                {trace.providerCalls.map((c, i) => (
                  <tr key={i}>
                    <td>{c.role}</td>
                    <td>{c.promptChars.toLocaleString()}</td>
                    <td>{c.outputChars.toLocaleString()}</td>
                    <td>
                      <code title={c.promptSha256}>{short(c.promptSha256)}</code>
                    </td>
                    <td>
                      <code title={c.outputSha256}>{short(c.outputSha256)}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section>
        <h2>Warnings</h2>
        <List items={trace.warnings} empty="No warnings were recorded." />
      </section>
    </div>
  );
}

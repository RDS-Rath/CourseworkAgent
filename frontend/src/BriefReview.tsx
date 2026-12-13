import { useState } from "react";
import { ListChecks } from "lucide-react";
import type { Assignment, Brief, Workspace } from "./api";

export function BriefReview({
  api,
  item,
}: {
  api: Workspace;
  item: Assignment;
}) {
  const [brief, setBrief] = useState<Brief>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (api.demo && item.id !== "sample-0")
    return (
      <p>
        Simulated upload. Open Sorting algorithm analysis to try the sample
        review.
      </p>
    );
  if (
    !api.demo &&
    (!/\.(md|txt|html?)$/i.test(item.filename) || item.size > 256 * 1024)
  )
    return (
      <p>
        File received. Requirement review supports UTF-8 TXT, Markdown and HTML
        files up to 256 KiB.
      </p>
    );

  async function review() {
    setLoading(true);
    setError("");
    try {
      setBrief(await api.brief(item.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to read the brief.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="review" aria-live="polite">
      {!brief && (
        <button disabled={loading} onClick={review}>
          <ListChecks size={17} />
          {loading
            ? "Reading brief…"
            : api.demo
              ? "Review sample requirements"
              : "Review requirements"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {brief && (
        <>
          <h3>{api.demo ? "Sample requirements" : "Possible requirements"}</h3>
          {brief.context && (
            <p>
              {brief.context.title} · {brief.context.module}
              {brief.context.university ? " · " + brief.context.university : ""}
            </p>
          )}
          <p>
            {brief.findings.length
              ? "Check these matches against the original brief."
              : "No matching instructions found. Check the original brief."}
          </p>
          {brief.truncated && (
            <p role="alert">Some lines or matches were shortened or omitted.</p>
          )}
          {brief.findings.map((f, i) => (
            <div className="finding" key={i + ":" + f.line + f.kind}>
              <small>
                <b>{f.kind}</b> · Line {f.line}
              </small>
              <div>{f.text}</div>
            </div>
          ))}
          {brief.review && (
            <section className="roles" aria-label="Rule-based review">
              <h3>Rule-based review</h3>
              <p>
                <b>{brief.review.label}</b>
                {api.demo && " This is synthetic sample data."}
              </p>
              {[...brief.review.roles, brief.review.grader].map((r) => (
                <div className="role" key={r.role}>
                  <h4>{r.title}</h4>
                  <p>{r.summary}</p>
                  {r.status === "failed" && (
                    <p role="alert">This check failed and was skipped.</p>
                  )}
                  {r.grade && (
                    <p>
                      <b>Status: {r.grade.status}</b> · {r.grade.reason}
                    </p>
                  )}
                  {r.items.map((it, i) => (
                    <div className="finding" key={i + ":" + it.label}>
                      <small>
                        <b>{it.label}</b>
                        {it.line ? " · Line " + it.line : ""}
                      </small>
                      <div>{it.text}</div>
                    </div>
                  ))}
                  {r.missing.length > 0 && (
                    <>
                      <small>
                        <b>Missing or unclear</b>
                      </small>
                      <ul>
                        {r.missing.map((m) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                    </>
                  )}
                  {r.nextSteps.length > 0 && (
                    <>
                      <small>
                        <b>Next steps</b>
                      </small>
                      <ul>
                        {r.nextSteps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              ))}
            </section>
          )}
          {brief.sha256 && (
            <details>
              <summary>Source details</summary>
              <small>{brief.lineCount} lines · SHA-256</small>
              <code>{brief.sha256}</code>
            </details>
          )}
        </>
      )}
    </div>
  );
}

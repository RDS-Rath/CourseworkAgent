import { useEffect, useState } from "react";
import type { ReviewFile, ReviewResult } from "./types";

function Drawing({ file }: { file: ReviewFile }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([new Uint8Array(file.bytes)], {type:"image/svg+xml"}));
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return <details className="drawing-inspection"><summary>Inspect {file.name}</summary>
    {url && <img src={url} alt={file.name} />}
    <p>{file.passages.length} inspected passages. Expand a scoring rule to see its evidence.</p>
  </details>;
}

export default function GradeCard({review,files}:{review:ReviewResult;files:ReviewFile[]}) {
  const grade = review.grade;
  return <section className="grade-card" data-testid="grade-card">
    <h3>Formative grade</h3>
    {grade ? <>
      <strong className="grade-total">{grade.earned === null ? "Grade withheld" : grade.earned + " / " + grade.possible}</strong>
      <p>{grade.explanation}</p>
      {grade.criteria.map(c => <section key={c.name}>
        <h4>{c.name} <span>{c.earned ?? "?"} / {c.possible}</span></h4>
        {c.checks.map((check,i) => <details key={i}>
          <summary>{check.earned ?? "?"} / {check.possible} · {check.description}</summary>
          <p>{check.reason}</p>
          {check.evidence.map((e,j) => <blockquote key={j}><strong>{e.filename} · {e.location}</strong><br/>{e.quote}</blockquote>)}
        </details>)}
      </section>)}
    </> : <p>No numerical grade. A matching, supported point scheme is needed to award marks.</p>}
    {files.filter(f=>/\.svg$/i.test(f.name)).map(f=><Drawing key={f.name} file={f}/>)}
  </section>;
}

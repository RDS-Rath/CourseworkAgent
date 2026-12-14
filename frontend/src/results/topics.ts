import { passagesOf } from "./DocumentReader";
import type { Run } from "./schema";

export type TopicOption = {
  id: string;
  title: string;
  sources: string[];
  origin: "example" | "research" | "stated";
  reason: string;
};

export type TopicAnalysis = {
  coverage: {
    mode: "full" | "partial" | "unknown";
    chunksRead: number | null;
    chunksTotal: number | null;
    passages: number;
  };
  rubric: {
    found: boolean;
    sources: string[];
    message: string;
  };
  question: { text: string; sources: string[] } | null;
  prescribed: { title: string; sources: string[] } | null;
  options: TopicOption[];
  recommendedId: string | null;
};

type Row = {
  label: string;
  line: number;
  id: string;
  text: string;
};
type Span = { start: number; end: number; label: string };
type Corpus = { text: string; spans: Span[] };
type Candidate = {
  title: string;
  sources: string[];
  origin: TopicOption["origin"];
  position: number;
};

const cleanSpace = (text: string) => text.replace(/\s+/g, " ").trim();
const alphaKey = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function tidyTopic(text: string) {
  return cleanSpace(text)
    .replace(/[;:,.\s]+$/g, "")
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/[;:,.\s]+$/g, "")
    .trim();
}

function usefulTopic(text: string) {
  if (text.length < 8 || text.length > 240) return false;
  if (
    /^(?:choose|select|write|answer|complete|submit|should|must|you)\b/i.test(
      text,
    )
  )
    return false;
  if (/\b(?:rubric|marking scheme|word count|submission)\b/i.test(text))
    return false;
  return /[a-z]/i.test(text);
}

function buildCorpus(rows: Row[]): Corpus {
  let text = "";
  const spans: Span[] = [];
  rows.forEach((row, index) => {
    const piece = row.text.replace(/\r\n?/g, "\n");
    if (!piece) return;
    if (text) {
      const previous = rows[index - 1];
      if (!previous || previous.line !== row.line) text += "\n";
      else text += " ";
    }
    const start = text.length;
    text += piece;
    spans.push({ start, end: text.length, label: row.label });
  });
  return { text, spans };
}

function labelsIn(spans: Span[], start: number, end: number) {
  const labels: string[] = [];
  for (const span of spans) {
    if (span.start < end && span.end > start && !labels.includes(span.label))
      labels.push(span.label);
  }
  return labels;
}

function captureFollowing(corpus: Corpus, start: number, maxLength: number) {
  const rest = corpus.text.slice(start, start + maxLength);
  let cut = rest.length;
  const boundaries = [
    /\b(?:examples?|samples?|possible|suitable|suggested)\s+(?:of\s+)?(?:(?:possible|suitable|suggested)\s+)?(?:focus\s+)?(?:topics?|questions?|titles?)\b/i,
    /\b(?:assessment|marking|grading)\s+(?:criteria|rubric|scheme)\b/i,
    /\n\s*(?:deliverables?|requirements?|submission|word\s+count|learning\s+outcomes?|instructions?|task)\b/i,
  ];
  for (const boundary of boundaries) {
    const match = boundary.exec(rest);
    if (match && match.index > 0) cut = Math.min(cut, match.index);
  }
  const blank = rest.search(/\n\s*\n/);
  if (blank > 0) cut = Math.min(cut, blank);
  const raw = rest.slice(0, cut);
  return { raw, end: start + cut };
}

function sentenceOrLine(raw: string) {
  let text = raw.replace(/^\s+/, "");
  const question = text.search(/[?？]/);
  if (question >= 0) return text.slice(0, question + 1);
  const newline = text.search(/\n/);
  if (newline >= 0) text = text.slice(0, newline);
  return text;
}

type QuestionCapture = {
  text: string;
  sources: string[];
  position: number;
};

function captureQuestion(corpus: Corpus, start: number, maxLength = 520) {
  const rest = captureFollowing(corpus, start, maxLength).raw;
  const leading = /^\s*/.exec(rest)?.[0].length ?? 0;
  const body = rest.slice(leading);
  const question = body.search(/[?？]/);
  const raw =
    question >= 0 ? body.slice(0, question + 1) : sentenceOrLine(body);
  return {
    text: tidyTopic(raw),
    start: start + leading,
    end: start + leading + raw.length,
  };
}

function anchoredQuestion(corpus: Corpus, index: number) {
  const lineStart = corpus.text.lastIndexOf("\n", Math.max(0, index - 1)) + 1;
  const before = corpus.text.slice(lineStart, index);
  const marker = /^[ \t]*(?:(?:[-•*]|\d{1,2}[.)])[ \t]*)?$/;
  if (marker.test(before)) return true;
  const span = corpus.spans.find(
    (item) => item.start <= index && item.end > index,
  );
  return span ? marker.test(corpus.text.slice(span.start, index)) : false;
}

function extractQuestions(corpus: Corpus): QuestionCapture[] {
  const anchored = /\bresearch\s+question\b\s*(?:is\s*)?[:\-–—]\s*/gi;
  const questions: QuestionCapture[] = [];
  let match: RegExpExecArray | null;
  while ((match = anchored.exec(corpus.text))) {
    if (!anchoredQuestion(corpus, match.index)) continue;
    const start = match.index + match[0].length;
    const captured = captureQuestion(corpus, start);
    if (!usefulTopic(captured.text) || /^examples?\b/i.test(captured.text))
      continue;
    questions.push({
      text: captured.text,
      sources: labelsIn(corpus.spans, match.index, captured.end),
      position: match.index,
    });
  }
  if (questions.length) return questions;

  const cues = [
    /\bresearch\s+question\b\s*(?:is\s*)?[:\-–—]?/gi,
    /\b(?:essay|investigation|project|assessment)\s+question\b\s*(?:is\s*)?[:\-–—]?/gi,
    /\bfocus\s+question\b\s*(?:is\s*)?[:\-–—]?/gi,
  ];
  const matches: RegExpExecArray[] = [];
  for (const cue of cues)
    while ((match = cue.exec(corpus.text))) matches.push(match);
  matches.sort((a, b) => a.index - b.index);
  for (const found of matches) {
    const start = found.index + found[0].length;
    const captured = captureQuestion(corpus, start);
    if (
      !usefulTopic(captured.text) ||
      /^examples?\b/i.test(captured.text) ||
      /^(?:or\s+)?focus$/i.test(captured.text)
    )
      continue;
    return [
      {
        text: captured.text,
        sources: labelsIn(corpus.spans, found.index, captured.end),
        position: found.index,
      },
    ];
  }
  return [];
}

function captureSimple(corpus: Corpus, start: number, maxLength = 320) {
  const rest = corpus.text.slice(start, start + maxLength);
  const leading = /^\s*/.exec(rest)?.[0].length ?? 0;
  const body = rest.slice(leading);
  const text = sentenceOrLine(body);
  return {
    text: tidyTopic(text),
    start: start + leading,
    end: start + leading + text.length,
  };
}

function extractPrescribed(corpus: Corpus) {
  const cues = [
    /\b(?:prescribed|fixed|set|assigned|compulsory)\s+(?:topic|question|title|prompt)\s*(?:is\s*)?[:\-–—]\s*/i,
    /\b(?:prescribed|fixed|set|assigned|compulsory)\s+(?:topic|question|title|prompt)\s+is\s+(?=\S)/i,
    /\b(?:topic|question|title|prompt)\s+(?:is\s+)?(?:prescribed|fixed|set)\s+as\s+(?=\S)/i,
    /\b(?:topic|question|title|prompt)\s+(?:is\s+)?(?:prescribed|fixed)\s*[:\-–—]\s*/i,
    /\b(?:must|are\s+required\s+to)\s+(?:answer|address)\s+(?:the\s+following\s+question|this\s+question)\s*[:\-–—]?\s*/i,
  ];
  for (const cue of cues) {
    const match = cue.exec(corpus.text);
    if (!match) continue;
    const captured = captureSimple(corpus, match.index + match[0].length);
    if (
      captured &&
      !/^(?:not|discussed|explained|covered|provided|given)\b/i.test(
        captured.text,
      ) &&
      usefulTopic(captured.text) &&
      !/\b(?:your choice|chosen by|select one)\b/i.test(captured.text)
    )
      return {
        title: captured.text,
        sources: labelsIn(corpus.spans, captured.start, captured.end),
      };
  }
  return null;
}

function captureListBlock(corpus: Corpus, start: number) {
  const rest = corpus.text.slice(start, start + 1400);
  let cut = rest.length;
  const boundaries = [
    /\n\s*(?:assessment\s+criteria|marking|rubric|deliverables?|requirements?|submission|word\s+count|learning\s+outcomes?|instructions?|task)\b/i,
    /\b(?:assessment\s+criteria|marking\s+(?:scheme|rubric)|submission\s+requirements?)\b/i,
  ];
  for (const boundary of boundaries) {
    const match = boundary.exec(rest);
    if (match && match.index > 0) cut = Math.min(cut, match.index);
  }
  return { raw: rest.slice(0, cut), end: start + cut };
}

function addCandidate(
  candidates: Candidate[],
  titleText: string,
  sources: string[],
  origin: Candidate["origin"],
  position: number,
) {
  const title = tidyTopic(titleText);
  if (!usefulTopic(title)) return;
  const key = alphaKey(title);
  if (!key) return;
  const existing = candidates.find((item) => alphaKey(item.title) === key);
  if (existing) {
    for (const source of sources)
      if (!existing.sources.includes(source)) existing.sources.push(source);
    if (origin === "example") existing.origin = "example";
    return;
  }
  candidates.push({ title, sources, origin, position });
}

function bulletPieces(block: string) {
  const marker = /(^|\n)[ \t]*(?:[-•*]|\d{1,2}[.)])[ \t]+/g;
  const markers: RegExpExecArray[] = [];
  let match: RegExpExecArray | null;
  while ((match = marker.exec(block))) markers.push(match);
  return markers.map((mark, index) => {
    const contentStart = mark.index + mark[0].length;
    const contentEnd =
      index + 1 < markers.length ? markers[index + 1].index : block.length;
    return {
      text: block.slice(contentStart, contentEnd),
      start: contentStart,
      end: contentEnd,
    };
  });
}

function inlineNumberPieces(block: string) {
  const marker = /(^|\s)\d{1,2}[.)]\s+/g;
  const markers: RegExpExecArray[] = [];
  let match: RegExpExecArray | null;
  while ((match = marker.exec(block))) markers.push(match);
  if (markers.length < 2) return [];
  return markers.map((mark, index) => {
    const contentStart = mark.index + mark[0].length;
    const contentEnd =
      index + 1 < markers.length ? markers[index + 1].index : block.length;
    return {
      text: block.slice(contentStart, contentEnd),
      start: contentStart,
      end: contentEnd,
    };
  });
}

function linePieces(block: string) {
  const pieces: { text: string; start: number; end: number }[] = [];
  const line = /[^\n]+/g;
  let match: RegExpExecArray | null;
  while ((match = line.exec(block)))
    pieces.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
  if (pieces.length <= 1 && pieces[0]?.text.includes(";")) {
    const base = pieces[0].start;
    return pieces[0].text
      .split(";")
      .map((part, index, all) => {
        const before = all.slice(0, index).join(";").length + (index ? 1 : 0);
        return {
          text: part,
          start: base + before,
          end: base + before + part.length,
        };
      })
      .filter((part) => part.text.trim());
  }
  return pieces;
}

function extractExamples(corpus: Corpus, candidates: Candidate[]) {
  const inlineExample =
    /\(\s*e\.g\.?,?\s+focus\s+on\s+([^()]{8,220})\)/gi;
  let match: RegExpExecArray | null;
  while ((match = inlineExample.exec(corpus.text))) {
    const value = match[1];
    const offset = match[0].indexOf(value);
    addCandidate(
      candidates,
      value,
      labelsIn(
        corpus.spans,
        match.index + offset,
        match.index + offset + value.length,
      ),
      "example",
      match.index + offset,
    );
  }
  const cue =
    /\b(?:examples?|samples?|possible|suitable|suggested)\s+(?:of\s+)?(?:(?:possible|suitable|suggested)\s+)?(?:focus\s+)?(?:topics?|questions?|titles?)\s*(?:include|are|might\s+be|could\s+be|you\s+might\s+explore|such\s+as)?\s*[:\-–—]?/gi;
  while ((match = cue.exec(corpus.text))) {
    const start = match.index + match[0].length;
    const block = captureListBlock(corpus, start);
    const bullets = bulletPieces(block.raw);
    const numbered = inlineNumberPieces(block.raw);
    const inline = numbered.length > bullets.length ? numbered : bullets;
    for (const piece of inline.length ? inline : linePieces(block.raw)) {
      const text = piece.text.split(/\n\s*\n/)[0];
      addCandidate(
        candidates,
        text,
        labelsIn(
          corpus.spans,
          start + piece.start,
          start + Math.max(piece.end, piece.start + text.length),
        ),
        "example",
        start + piece.start,
      );
    }
  }
}

function extractStated(corpus: Corpus, candidates: Candidate[]) {
  const stated =
    /(?:^|\n)\s*(?:topic|title|theme|option)\s*\d{0,2}\s*[:\-–—]\s*([^\n]{8,220})/gi;
  let match: RegExpExecArray | null;
  while ((match = stated.exec(corpus.text))) {
    const value = match[1];
    if (!value || /\b(?:choose|select|prescribed|fixed)\b/i.test(value))
      continue;
    const offset = match[0].indexOf(value);
    addCandidate(
      candidates,
      value,
      labelsIn(
        corpus.spans,
        match.index + offset,
        match.index + offset + value.length,
      ),
      "stated",
      match.index,
    );
  }
}

const STOP_WORDS = new Set(
  (
    "the and for with from that this these those how what why when where which " +
    "does do is are a an of in on to by as or students student using use used " +
    "assignment coursework essay report project question topic focus write discuss"
  ).split(" "),
);

function terms(text: string) {
  return (text.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) ?? []).filter(
    (word) => !STOP_WORDS.has(word),
  );
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  return names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
}

function recommend(run: Run, candidates: Candidate[]) {
  const context = [
    ...(run.plan?.deliverables ?? []),
    ...(run.plan?.criteria ?? []),
  ].map((item) => ({
    name: item.title,
    terms: new Set(terms(item.title + " " + item.description)),
  }));
  for (const verdict of run.assessment?.verdicts ?? [])
    context.push({ name: verdict.criterion, terms: new Set(terms(verdict.criterion)) });

  const scored = candidates.map((candidate) => {
    const own = new Set(terms(candidate.title));
    const linked = context
      .map((item) => ({
        name: item.name,
        shared: [...own].filter((word) => item.terms.has(word)),
      }))
      .filter((item) => item.shared.length);
    const sharedCount = linked.reduce(
      (total, item) => total + item.shared.length,
      0,
    );
    let score = candidate.origin === "example" ? 3 : 1;
    if (candidate.origin === "research") score += 1;
    score += Math.min(4, sharedCount);
    if (candidate.title.length >= 25 && candidate.title.length <= 170) score += 1;
    if (
      /\b(?:compare|comparison|relationship|effect|impact|influence|role|evaluate|causes?)\b/i.test(
        candidate.title,
      )
    )
      score += 1;
    const linkedNames = linked.slice(0, 2).map((item) => item.name);
    const reasons: string[] = [];
    if (candidate.origin === "example")
      reasons.push("The brief explicitly lists it as an example focus.");
    if (candidate.origin === "research")
      reasons.push("It follows the stated research question closely.");
    if (candidate.origin === "stated")
      reasons.push("It is stated as a topic in the instructions.");
    if (linkedNames.length)
      reasons.push(
        "It connects to " +
          joinNames(linkedNames.map((name) => `“${name}”`)) +
          " through shared language.",
      );
    else
      reasons.push(
        "It is distinct and narrow enough to plan research without adding requirements.",
      );
    return { candidate, score, reason: reasons.join(" ") };
  });

  const orderedByScore = [...scored].sort(
    (a, b) => b.score - a.score || a.candidate.position - b.candidate.position,
  );
  const best = orderedByScore[0]?.candidate;
  const orderedByPosition = [...scored].sort(
    (a, b) => a.candidate.position - b.candidate.position,
  );
  return {
    options: orderedByPosition.map((item, index) => ({
      id: "T" + (index + 1),
      title: item.candidate.title,
      sources: item.candidate.sources,
      origin: item.candidate.origin,
      reason: item.reason,
    })),
    recommendedId: best
      ? "T" +
        (orderedByPosition.findIndex((item) => item.candidate === best) + 1)
      : null,
  };
}

function rubricAnalysis(run: Run, corpus: Corpus) {
  const missing =
    /\b(?:no|without|not\s+provided|not\s+supplied|missing)\s+(?:separate\s+)?(?:marking\s+)?(?:scheme|rubric)\b/i.test(
      corpus.text,
    ) ||
    /\b(?:marking\s+scheme|rubric)\s+(?:is\s+)?(?:not\s+(?:provided|supplied)|missing)\b/i.test(
      corpus.text,
    );
  const positive =
    /\b(?:marking\s+(?:scheme|rubric)|assessment\s+rubric|rubric|weighted\s+criteria|marks?\s+(?:are\s+)?(?:allocated|available))\b/i.exec(
      corpus.text,
    );
  const weightSources = run.assessment?.weightSources ?? [];
  const positiveSources = positive
    ? labelsIn(corpus.spans, positive.index, positive.index + positive[0].length)
    : [];
  const sources = [...weightSources, ...positiveSources].filter(
    (source, index, all) => all.indexOf(source) === index,
  );
  const found =
    !missing && Boolean((run.assessment?.weightsInBrief && weightSources.length) || positive);
  return {
    found,
    sources,
    message: found
      ? "Marking, weighting or rubric information appears in the supplied instructions."
      : run.assessment
        ? "No weighted marking scheme was identified in the supplied passages. If a separate rubric exists, its requirements are missing."
        : "No assessment was produced, so rubric coverage cannot be confirmed.",
  };
}

export function analyzeTopics(run: Run): TopicAnalysis {
  const rows = passagesOf(run)
    .filter((row) => Boolean(row.text))
    .map((row) => ({
      label: row.label,
      line: row.line,
      id: row.id,
      text: row.text ?? "",
    }));
  const corpus = buildCorpus(rows);
  const questions = extractQuestions(corpus);
  const question = questions[0]
    ? { text: questions[0].text, sources: questions[0].sources }
    : null;
  const prescribed = extractPrescribed(corpus);
  const candidates: Candidate[] = [];
  if (!prescribed) {
    extractExamples(corpus, candidates);
    extractStated(corpus, candidates);
    for (const item of questions)
      addCandidate(
        candidates,
        item.text,
        item.sources,
        "research",
        item.position,
      );
  }
  const { options, recommendedId } = recommend(run, candidates);
  return {
    coverage: {
      mode: run.trace.coverage?.mode ?? "unknown",
      chunksRead: run.trace.coverage?.chunksRead ?? null,
      chunksTotal: run.trace.coverage?.chunksTotal ?? null,
      passages: rows.length,
    },
    rubric: rubricAnalysis(run, corpus),
    question,
    prescribed,
    options,
    recommendedId: prescribed ? null : recommendedId,
  };
}

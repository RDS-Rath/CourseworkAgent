import type { Run } from "./schema";

export type OutlinePoint = { key: string; text: string };
export type OutlineSection = {
  key: string;
  deliverableId: string;
  title: string;
  points: OutlinePoint[];
};
export type Outline = {
  topic: string;
  sections: OutlineSection[];
};

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function nextKey(existing: string[], prefix: string) {
  let highest = 0;
  for (const key of existing) {
    const match = new RegExp("^" + prefix + "(\\d+)$").exec(key);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return prefix + (highest + 1);
}

const literatureReviewPoints = (topic: string, method: string | null) => [
  `Review focus — ${topic}`,
  method ??
    "State your review method: how you will search for and select literature.",
  "Compare the evidence you find across themes, noting agreement, difference or uncertainty.",
  "Identify a research gap or unresolved question to explore.",
  "Draw out implications for your essay without treating the literature as settled.",
];

const presentationPoints = (topic: string) => [
  `Opening question — ${topic}`,
  "Context: give the background the audience needs.",
  "Main points: arrange your key ideas in a logical order.",
  "Support: leave room for examples, explanations or sources you can discuss.",
  "Close: summarise the takeaway and invite questions if appropriate.",
];

const presentationPattern = /\bpresentations?\b|\bslides?\b|\btalks?\b/;
const literatureMethodPattern = /literature|sources?|studies|select|search/i;

// A short question from the supplied guide about selecting literature, used
// verbatim as the review-method prompt. Anything long or non-question is skipped.
function literatureGuideQuestion(run: Run): string | null {
  for (const entry of run.trace.evidence) {
    if (!entry.text) continue;
    for (const sentence of sentences(entry.text)) {
      if (sentence.length > 300) continue;
      if (sentence.endsWith("?") && literatureMethodPattern.test(sentence))
        return sentence;
    }
  }
  return null;
}

function suggestedPoints(
  title: string,
  description: string,
  topic: string,
  method: string | null,
): string[] | null {
  if (!description.trim()) return null;
  if (!topic.trim()) return null;
  const combined = `${title}\n${description}`.toLowerCase();
  const presentation = presentationPattern.test(combined);
  const literatureReview =
    /(?:literature|research|systematic)[\s-]+reviews?\b/.test(combined) ||
    /\breviews? of (?:the )?(?:literature|research)\b/.test(combined);
  const presentationTitle = presentationPattern.test(title.toLowerCase());
  if (presentation && presentationTitle) return presentationPoints(topic);
  if (literatureReview) return literatureReviewPoints(topic, method);
  if (presentation) return presentationPoints(topic);
  return null;
}

// Builds a starting outline using only the topic the student chose and the
// deliverable titles and descriptions already derived from the brief.
// Recognised formats receive non-committal structural suggestions.
export function buildOutline(run: Run, topic: string): Outline {
  const planned = run.plan?.deliverables ?? [];
  const source = planned.length
    ? planned
    : run.deliverables.map((d) => ({
        id: d.id,
        title: d.title,
        description: "",
        sources: [] as string[],
      }));
  const method = literatureGuideQuestion(run);
  const sections: OutlineSection[] = source.map((item, index) => {
    const suggested = suggestedPoints(
      item.title,
      item.description,
      topic,
      method,
    );
    const seeded = (suggested ?? sentences(item.description).slice(0, 8)).map(
      (text, point) => ({ key: `p${index}-${point}`, text }),
    );
    return {
      key: "s" + index,
      deliverableId: item.id,
      title: item.title,
      points: seeded.length ? seeded : [{ key: `p${index}-0`, text: "" }],
    };
  });
  if (!sections.length)
    sections.push({
      key: "s0",
      deliverableId: "",
      title: "",
      points: [{ key: "p0-0", text: "" }],
    });
  return { topic, sections };
}

// Canonical fingerprint of everything approval depends on: the topic and
// every editable title and point. Any edit or topic change alters it.
export function outlineKey(topic: string, outline: Outline): string {
  return JSON.stringify([
    topic,
    outline.sections.map((section) => [
      section.title,
      section.points.map((point) => point.text),
    ]),
  ]);
}

const remap = (
  outline: Outline,
  key: string,
  change: (section: OutlineSection) => OutlineSection,
): Outline => ({
  ...outline,
  sections: outline.sections.map((section) =>
    section.key === key ? change(section) : section,
  ),
});

export function setSectionTitle(
  outline: Outline,
  key: string,
  title: string,
): Outline {
  return remap(outline, key, (section) => ({ ...section, title }));
}

export function setPointText(
  outline: Outline,
  sectionKey: string,
  pointKey: string,
  text: string,
): Outline {
  return remap(outline, sectionKey, (section) => ({
    ...section,
    points: section.points.map((point) =>
      point.key === pointKey ? { ...point, text } : point,
    ),
  }));
}

export function addPoint(outline: Outline, sectionKey: string): Outline {
  return remap(outline, sectionKey, (section) => ({
    ...section,
    points: [
      ...section.points,
      {
        key: nextKey(
          section.points.map((point) => point.key),
          "p" + sectionKey.slice(1) + "-",
        ),
        text: "",
      },
    ],
  }));
}

export function removePoint(
  outline: Outline,
  sectionKey: string,
  pointKey: string,
): Outline {
  return remap(outline, sectionKey, (section) => ({
    ...section,
    points:
      section.points.length > 1
        ? section.points.filter((point) => point.key !== pointKey)
        : section.points,
  }));
}

export function addSection(outline: Outline): Outline {
  const key = nextKey(
    outline.sections.map((section) => section.key),
    "s",
  );
  return {
    ...outline,
    sections: [
      ...outline.sections,
      {
        key,
        deliverableId: "",
        title: "",
        points: [{ key: "p" + key.slice(1) + "-0", text: "" }],
      },
    ],
  };
}

export function removeSection(outline: Outline, key: string): Outline {
  if (outline.sections.length <= 1) return outline;
  return {
    ...outline,
    sections: outline.sections.filter((section) => section.key !== key),
  };
}

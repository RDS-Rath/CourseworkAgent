import { sourceLines } from "../sources/SourceReader";
import type { Source } from "./context";

export const categories = ["Deliverables", "Marking criteria", "Constraints", "Deadline", "Topic choice"] as const;
type Category = typeof categories[number];
export interface Finding { source: Source; quote: string; category: Category; location: string; row: number }

export function analyseBrief(sources: Source[]) {
  const findings: Finding[] = [];
  const deadlines = new Set<string>();
  const weights = new Map<string, Set<string>>();
  let hasWeight = false, fixed = false, choice = false;
  for (const source of sources) {
    const lines = sourceLines(source.filename, source.content).split(/\n+/).map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
    let location = "";
    let row = 0;
    const seen = new Set<string>();
    function add(category: Category, quote: string) {
      const key = JSON.stringify([category, location, quote]);
      if (!seen.has(key)) findings.push({ source, category, quote, location, row });
      seen.add(key);
    }
    for (let i = 0; i < lines.length; i++) {
      row = i;
      const line = lines[i];
      if ((/\.docx$/i.test(source.filename) && line.startsWith("Section: ")) || (/\.pdf$/i.test(source.filename) && /^Page \d+$/.test(line))) {
        location = line;
        continue;
      }
      const before = lines[i - 1] ?? "";
      const weighted = line.match(/\b(\d+(?:\.\d+)?)\s*%/);
      if (weighted && !/\b(?:confidence interval|test split|training split|accuracy target)\b/i.test(line)) {
        hasWeight = true;
        const quote = /^\d+(?:\.\d+)?\s*%$/.test(line) && before ? before + " " + line : line;
        add("Marking criteria", quote);
        const label = quote.replace(/\d+(?:\.\d+)?\s*%/g,"").replace(/[^a-z0-9 ]/gi,"").trim().toLowerCase();
        if (label) {
          const values = weights.get(label) ?? new Set<string>();
          values.add(weighted[1]); weights.set(label, values);
        }
      } else if (/\b(?:marks?|weighting|graded on|assessed on|marking criteria)\b/i.test(line)) add("Marking criteria",line);
      if (/\b(?:submit|deliverables?|produce|implement|build|present(?:ation)?|final essay|submission|write|create)\b/i.test(line)) add("Deliverables",line);
      if (/\b(?:must|maximum|minimum|words|minutes|group|individual|format|required|need to|limit|only)\b/i.test(line)) add("Constraints",line);
      if (/\b(?:due(?!\s+to\b)(?: date)?|deadline|submit by|submission date)\b/i.test(line)) {
        const quote = /(?:due|date|deadline|by)\s*[:\-]?$/.test(line.toLowerCase()) && lines[i+1] ? line+" "+lines[i+1] : line;
        add("Deadline",quote);
        for (const match of quote.matchAll(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:\s+\d{4})?)\b/gi)) deadlines.add(match[0].toLowerCase());
      }
      if (/\b(?:fixed|assigned|prescribed|given) topic|(?:do not|cannot|may not) choose.{0,30}topic/i.test(line)) {
        fixed = true; add("Topic choice",line);
      } else if (/\b(?:choos(?:e|ing)|select|pick|propose)\b.{0,48}\b(?:topic|subject|theme|research question)|topic of your choice|your own.{0,35}interests/i.test(line)) {
        choice = true; add("Topic choice",line);
      }
    }
  }
  const flags: string[] = [];
  for (const category of ["Deliverables","Marking criteria","Constraints","Deadline"] as const) {
    if (!findings.some(f => f.category === category)) flags.push(category + ": no explicit match found.");
  }
  if (!hasWeight) flags.push("No explicit percentage weights found.");
  if (deadlines.size > 1) flags.push("Several submission dates appear. Check which deliverable each belongs to.");
  for (const [label, values] of weights) if (values.size > 1) flags.push("Check differing weights for " + label + ".");
  if (choice && fixed) flags.push("Both assigned-topic and topic-choice instructions appear. Confirm which applies.");
  return {findings, flags, open: choice && !fixed};
}

export const topicPrompt = "Suggest three topic options based on the brief. Use exactly three numbered lines, each giving a concrete topic and one sentence explaining its fit. I may choose my own topic.";
export const planPrompt = "Draft a work plan for this brief. Use numbered steps tied to the actual deliverables and rubric. Separate suggested tasks from requirements. Leave absent weights and deadlines unspecified.";
export const revisionPrompt = "Revise the previous work plan with this change: ";

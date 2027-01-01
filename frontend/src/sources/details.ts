import type { SourceFile } from "./intake";
import { sourceLines } from "./SourceReader";

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const month = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const dates = new RegExp("\\b(?:\\d{4}-\\d\\d?-\\d\\d?|\\d\\d?[./-]\\d\\d?[./-]\\d{4}|\\d\\d?(?:st|nd|rd|th)?\\s+" + month + "|"+month+"\\s+\\d\\d?(?:st|nd|rd|th)?)(?:,?\\s+\\d{4})?\\b","gi");

function calendarDate(raw: string) {
  const parts = raw.toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1").split(/[, ./-]+/);
  if (parts.length !== 3) return "";
  let [day, mon, year] = parts;
  if (day.length === 4) [day, year] = [year, day];
  else if (/^[a-z]/.test(day)) [day, mon] = [mon, day];
  else if (+day <= 12 && +mon <= 12 && +day !== +mon) return "";
  const m = Number(mon) || months.indexOf(mon.slice(0,3)) + 1;
  const iso = [year, String(m).padStart(2,"0"), day.padStart(2,"0")].join("-");
  const d = new Date(iso + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().startsWith(iso) ? iso : "";
}

export function suggestDetails(files: SourceFile[]) {
  let title = "", institution = "", module = "", heading = "";
  const evidence: string[] = [];
  const times = new Set<string>();
  const candidates = new Set<string>();
  for (const file of files) {
    const lines = sourceLines(file.filename, file.content)
      .split(/\r?\n/).map(s => s.replace(/[*#_]/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const line = /\.docx$/i.test(file.filename) ? lines[i].replace(/^Section: /, "") : lines[i];
      if (/^Page \d+$|^Sheet: |^\[(?:OCR|Unreadable page)\b/i.test(line)) continue;
      const next = lines[i+1] ?? "";
      const label = line.match(/^(?:(?:coursework|assignment|assessment|project) )?(title|institution|university|module(?: name| title| code)?)\s*(?:[:–-]\s*(.*)|$)/i);
      if (label) {
        const value = (label[2] || next).trim();
        if (value.length <= 120) {
          if (/^module/i.test(label[1])) module ||= value;
          else if (/^title/i.test(label[1])) title ||= value;
          else institution ||= value;
        }
      } else if (line.length <= 90 && /^(?:University of |[^:]{1,60} University\b)/i.test(line)) {
        institution ||= line;
      } else if (line.length <= 120 && !/[:]|deadline|due\b|submit\b/i.test(line)) {
        heading ||= line;
      }
      const clue = /\b(?:deadline|due(?: date)?|submit(?:ted)? by|submission (?:date|by|cut.off))\b/i.exec(line);
      if (!clue) continue;
      const tail = line.slice(clue.index, clue.index + 150);
      const context = dates.test(tail) ? tail : tail + " " + next.slice(0,100);
      dates.lastIndex = 0;
      const found = context.match(dates);
      const clock = /\b(\d{1,2})(?::([0-5]\d)\s*(am|pm)?|\s*(am|pm))\b/i.exec(context);
      if (clock) {
        const period = (clock[3] || clock[4] || "").toLowerCase();
        let hour = Number(clock[1]);
        if (period && hour >= 1 && hour <= 12) hour = hour % 12 + (period === "pm" ? 12 : 0);
        if (hour < 24) times.add(String(hour).padStart(2,"0") + ":" + (clock[2] || "00"));
      }
      if (found || tail.length < 70) {
        if (evidence.length < 4) evidence.push(file.filename + " · " + context);
        for (const date of found ?? [""]) candidates.add(calendarDate(date));
      }
    }
  }
  return { title: title || heading || files[0]?.filename.replace(/\.[^.]+$/, "").slice(0,120) || "",
    institution, module, evidence, dueTime: candidates.size === 1 && times.size === 1 ? [...times][0] : "", dueDate: candidates.size === 1 ? [...candidates][0] : "" };
}

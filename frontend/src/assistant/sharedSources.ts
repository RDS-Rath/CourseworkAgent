import { visibleSourceText } from "../sources/SourceReader";
import type { Source } from "./context";

/** The readable text of one project's sources, as shared with an external client. */
export function sharedSources(sources: Source[] = []) {
  return sources
    .map((s) => ({ id: s.id, filename: s.filename, text: visibleSourceText(s.filename, s.content) }))
    .filter((s) => s.text.trim());
}

"""Pure parsing and validation for untrusted model output. Nothing here is course or topic specific."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

MAX_DELIVERABLES = 8
MAX_CRITERIA = 20
MAX_NOTES = 10
MAX_TEXT = 1500
MAX_COMMENT = 800
MAX_OVERALL = 3000
MIN_WORDS = 120
VERDICTS = ("Met", "Partly met", "Not met", "Cannot judge")
PLACEHOLDER = "[TO BE COMPLETED BY STUDENT: "

_LABEL = re.compile(r"\bS(\d{1,3})\b")
_CITATION = re.compile(r"\[(S\d{1,3}(?:\s*,\s*S\d{1,3})*)\]")
_DELIVERABLE_HEADING = re.compile(r"^\s{0,3}#{1,2}\s*Deliverable\s+(D\d{1,2})\b[^\n]*$", re.IGNORECASE | re.MULTILINE)
_PLAN_HEADING = re.compile(
    r"^\s{0,3}##\s*(Deliverable|Criterion|Assumption|Optional)(?:\s+guidance)?\s+([DCAO]\d{1,2})\s*[:.\-\u2013\u2014]\s*(.+?)\s*$",
    re.IGNORECASE,
)
_PLACEHOLDER_SPAN = re.compile(r"\[TO BE COMPLETED BY STUDENT:[^\]]*\]", re.IGNORECASE)
_PLAN_KINDS = {"deliverable": "D", "criterion": "C", "assumption": "A", "optional": "O"}
_VERDICT_HEADING = re.compile(r"^\s{0,3}#{2,4}\s*(C\d{1,2})\b.*$", re.IGNORECASE | re.MULTILINE)
_SCORE = re.compile(
    r"\b\d+(?:\.\d+)?\s*(?:/|out of)\s*\d+(?:\.\d+)?\b|\b(?:score|mark|marks|grade)\s*[:=]\s*\d+(?:\.\d+)?\b",
    re.IGNORECASE,
)
_CLAIMS = (
    (
        "consent-or-approval",
        re.compile(
            r"\b(?:(?:informed\s+)?(?:consent|approval|permission)\s+(?:was|were|has been|have been)\s+"
            r"(?:obtained|granted|given|received|secured)"
            r"|(?:obtained|received|secured|gained)\s+(?:informed\s+|written\s+|verbal\s+|ethics\s+)?"
            r"(?:consent|approval|permission)"
            r"|all\s+(?:group\s+)?(?:members|participants)\s+(?:agreed|consented))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "work-performed",
        re.compile(
            r"\b(?:we|i)\s+(?:ran|conducted|performed|carried out|measured|surveyed|interviewed|tested|collected)\b",
            re.IGNORECASE,
        ),
    ),
)


@dataclass(frozen=True, slots=True)
class PlanItem:
    id: str
    title: str
    description: str
    sources: tuple[str, ...]


@dataclass(slots=True)
class Plan:
    deliverables: list[PlanItem] = field(default_factory=list)
    criteria: list[PlanItem] = field(default_factory=list)
    assumptions: list[PlanItem] = field(default_factory=list)
    optional: list[PlanItem] = field(default_factory=list)
    dropped: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def clip(text: str, limit: int) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "\u2026"


def labels_in(text: str, known: Iterable[str]) -> tuple[list[str], list[str]]:
    """Return (valid labels in order, unknown labels) for S-labels in text."""
    allowed = set(known)
    valid: list[str] = []
    unknown: list[str] = []
    for number in _LABEL.findall(text):
        label = f"S{number}"
        bucket = valid if label in allowed else unknown
        if label not in bucket:
            bucket.append(label)
    return valid, unknown


def _blocks(text: str) -> list[tuple[re.Match[str], list[str]]]:
    blocks: list[tuple[re.Match[str], list[str]]] = []
    for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        heading = _PLAN_HEADING.match(line)
        if heading:
            blocks.append((heading, []))
        elif blocks:
            blocks[-1][1].append(line)
    return blocks


def parse_plan(text: str, known_labels: Iterable[str]) -> Plan:
    known = list(known_labels)
    plan = Plan()
    seen: set[str] = set()
    for heading, body in _blocks(text):
        kind, item_id, title = heading.group(1).lower(), heading.group(2).upper(), heading.group(3)
        if item_id in seen or not item_id.startswith(_PLAN_KINDS[kind]):
            continue
        seen.add(item_id)
        sources: list[str] = []
        rest: list[str] = []
        for line in body:
            if line.strip().lower().startswith("sources:"):
                valid, unknown = labels_in(line, known)
                sources += [s for s in valid if s not in sources]
                if unknown:
                    plan.warnings.append(f"{item_id} cited unknown sources: {', '.join(unknown)}")
            else:
                rest.append(line)
        item = PlanItem(item_id, clip(title, 200), clip("\n".join(rest), MAX_TEXT), tuple(sources))
        target, limit = {
            "deliverable": (plan.deliverables, MAX_DELIVERABLES),
            "criterion": (plan.criteria, MAX_CRITERIA),
            "assumption": (plan.assumptions, MAX_NOTES),
            "optional": (plan.optional, MAX_NOTES),
        }[kind]
        if len(target) < limit:
            target.append(item)
        elif kind in {"deliverable", "criterion"}:
            plan.dropped.append(f"{item_id}: {item.title}")
            plan.warnings.append(f"{item_id} was not planned: more than {limit} {kind} items were listed.")
        else:
            plan.warnings.append(f"Ignored {item_id}: more than {limit} {kind} items.")
    return plan


def parse_deliverables(text: str, expected: Iterable[str]) -> tuple[dict[str, str], list[str]]:
    """Split author or reviser output into {deliverable id: markdown body}. Returns (sections, warnings)."""
    wanted = {e.upper() for e in expected}
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    matches = list(_DELIVERABLE_HEADING.finditer(text))
    sections: dict[str, str] = {}
    warnings: list[str] = []
    for i, match in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        item_id = match.group(1).upper()
        body = text[match.end():end].strip()
        if item_id not in wanted:
            warnings.append(f"Ignored unplanned deliverable {item_id}.")
        elif item_id in sections:
            warnings.append(f"Ignored duplicate section for {item_id}.")
        elif body:
            sections[item_id] = body
    return sections, warnings


def citations(markdown: str) -> list[str]:
    found: list[str] = []
    for group in _CITATION.findall(markdown):
        for label in re.findall(r"S\d{1,3}", group):
            if label not in found:
                found.append(label)
    return found


def strip_unknown_citations(markdown: str, known: Iterable[str]) -> tuple[str, list[str]]:
    allowed = set(known)
    removed: list[str] = []

    def replace(match: re.Match[str]) -> str:
        labels = re.findall(r"S\d{1,3}", match.group(1))
        kept = [label for label in labels if label in allowed]
        removed.extend(label for label in labels if label not in allowed and label not in removed)
        if not kept:
            return "[citation removed: unknown source]"
        return "[" + ", ".join(kept) + "]"

    return _CITATION.sub(replace, markdown), removed


def word_count(markdown: str) -> int:
    return len(re.findall(r"\w+", markdown))


def unsupported_claims(markdown: str) -> list[str]:
    """Flag claims of consent, approval or work performed. They need student confirmation, never assumption."""
    cleaned = _PLACEHOLDER_SPAN.sub("", markdown)
    return [name for name, pattern in _CLAIMS if pattern.search(cleaned)]


def scrub_scores(text: str) -> tuple[str, bool]:
    scrubbed, count = _SCORE.subn("[score removed]", text)
    return scrubbed, count > 0


def normalise_verdict(raw: str) -> str:
    cleaned = re.sub(r"[^a-z ]", "", raw.lower()).strip()
    for verdict in VERDICTS:
        if cleaned == verdict.lower() or cleaned.startswith(verdict.lower()):
            return verdict
    return "Cannot judge"


_ANY_HEADING = re.compile(r"^\s{0,3}#{1,6}\s", re.MULTILINE)
_VERDICT_LINE = re.compile(r"^\s*(?:[-*]\s*)?\**Verdict\**\s*:\**\s*(.+)$", re.IGNORECASE | re.MULTILINE)
_EVIDENCE_LINE = re.compile(r"^\s*(?:[-*]\s*)?\**Evidence\**\s*:\**\s*(.+)$", re.IGNORECASE | re.MULTILINE)
_COMMENT = re.compile(r"^\s*(?:[-*]\s*)?\**Comment\**\s*:\**\s*(.+(?:\n(?!\s*(?:[-*]\s*)?\**(?:Verdict|Evidence)\b).+)*)",
                      re.IGNORECASE | re.MULTILINE)


def _section(text: str, name: str) -> str:
    match = re.search(rf"^\s{{0,3}}##\s*{name}[^\n]*\n(.*?)(?=^\s{{0,3}}#{{1,6}}\s|\Z)", text, re.IGNORECASE | re.MULTILINE | re.DOTALL)
    return match.group(1) if match else ""


def parse_verdicts(
    text: str,
    criteria_ids: Iterable[str],
    known_labels: Iterable[str],
    deliverable_ids: Iterable[str],
) -> tuple[dict[str, dict[str, object]], str, list[str], list[str]]:
    """Return (verdicts by criterion id, overall feedback, next steps, warnings). Missing verdicts are Cannot judge."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    wanted = [c.upper() for c in criteria_ids]
    labels = set(known_labels) | {d.upper() for d in deliverable_ids}
    warnings: list[str] = []
    verdicts: dict[str, dict[str, object]] = {}
    headings = [m for m in _ANY_HEADING.finditer(text)]
    for match in _VERDICT_HEADING.finditer(text):
        cid = match.group(1).upper()
        if cid not in wanted or cid in verdicts:
            continue
        following = next((h.start() for h in headings if h.start() > match.start()), len(text))
        body = text[match.end():following]
        verdict, evidence, comment = _VERDICT_LINE.search(body), _EVIDENCE_LINE.search(body), _COMMENT.search(body)
        tokens = re.findall(r"\b[SD]\d{1,3}\b", evidence.group(1).upper()) if evidence else []
        comment_text, scrubbed = scrub_scores(clip(comment.group(1) if comment else "", MAX_COMMENT))
        if scrubbed:
            warnings.append(f"{cid}: numeric scores were removed from grader output.")
        verdicts[cid] = {
            "verdict": normalise_verdict(verdict.group(1)) if verdict else "Cannot judge",
            "evidence": list(dict.fromkeys(t for t in tokens if t in labels)),
            "comment": comment_text,
        }
    for cid in wanted:
        if cid not in verdicts:
            verdicts[cid] = {"verdict": "Cannot judge", "evidence": [], "comment": "No verdict was returned for this criterion."}
            warnings.append(f"{cid}: no verdict returned.")
    overall, scrubbed = scrub_scores(clip(_section(text, "Overall"), MAX_OVERALL))
    if scrubbed:
        warnings.append("Numeric scores were removed from overall feedback.")
    steps = [
        clip(re.sub(r"^\s*(?:[-*]|\d+[.)])\s*", "", line), 300)
        for line in _section(text, "Next steps").splitlines()
        if line.strip()
    ][:10]
    return verdicts, overall, steps, warnings


def table_cell(text: str) -> str:
    return re.sub(r"\s+", " ", text).replace("|", "\\|").strip()


def deliverable_filename(item_id: str, title: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:50] or "deliverable"
    return f"{item_id.lower()}-{slug}.md"

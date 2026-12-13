from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Protocol

MODE = "rule-based"
LABEL = "Rule-based review. No AI model was used and nothing is scored."
MAX_ITEMS = 20
MAX_NOTES = 10
MAX_TEXT = 300
MAX_LABEL = 60

_TIMEZONE = re.compile(r"\b(?:GMT|UTC|BST|CET|CEST|EST|EDT|CST|CDT|PST|PDT)\b|\bUTC?[+-]\d{1,2}\b", re.IGNORECASE)
_PERCENT = re.compile(r"(\d{1,3}(?:\.\d+)?)\s?%")


@dataclass(frozen=True, slots=True)
class ReviewRequest:
    title: str
    module: str
    university: str
    findings: tuple[dict[str, Any], ...]
    line_count: int
    truncated: bool

    def of(self, *kinds: str) -> list[dict[str, Any]]:
        return [f for f in self.findings if f["kind"] in kinds]

    def label(self) -> str:
        return f'"{self.title}" · {self.module}' + (f" · {self.university}" if self.university else "")

    def context(self) -> dict[str, str]:
        return {"title": self.title, "module": self.module, "university": self.university}


class Worker(Protocol):
    role: str
    title: str

    def run(self, request: ReviewRequest) -> dict[str, Any]: ...


class Grader(Protocol):
    role: str
    title: str

    def run(self, request: ReviewRequest, results: Sequence[dict[str, Any]]) -> dict[str, Any]: ...


def item(label: str, line: int | None, text: str) -> dict[str, Any]:
    line = line if isinstance(line, int) and not isinstance(line, bool) else None
    return {"label": label[:MAX_LABEL], "line": line, "text": text[:MAX_TEXT]}


def role_result(
    role: str,
    title: str,
    summary: str,
    items: Sequence[dict[str, Any]] = (),
    missing: Sequence[str] = (),
    next_steps: Sequence[str] = (),
    status: str = "ok",
    grade: dict[str, Any] | None = None,
) -> dict[str, Any]:
    result: dict[str, Any] = {
        "role": role,
        "title": title,
        "mode": MODE,
        "status": status,
        "summary": summary[: MAX_TEXT * 2],
        "items": [item(str(i["label"]), i.get("line"), str(i["text"])) for i in items[:MAX_ITEMS]],
        "missing": [str(m)[:MAX_TEXT] for m in missing[:MAX_NOTES]],
        "nextSteps": [str(s)[:MAX_TEXT] for s in next_steps[:MAX_NOTES]],
    }
    if grade is not None:
        result["grade"] = grade
    return result


def failed_result(role: str, title: str) -> dict[str, Any]:
    return role_result(role, title, "This check could not run, so its results are missing.", status="failed")


def normalise(role: str, title: str, raw: object) -> dict[str, Any]:
    """Re-bound any worker output so replacement workers cannot return unbounded or malformed data."""
    try:
        if not isinstance(raw, dict) or raw.get("status") not in {"ok", "failed"}:
            return failed_result(role, title)
        grade = raw.get("grade")
        if grade is not None:
            grade = {"status": str(grade["status"]), "reason": str(grade["reason"]), "score": None}
        return role_result(
            role,
            title,
            str(raw["summary"]),
            [i for i in raw["items"] if isinstance(i, dict)],
            raw["missing"],
            raw["nextSteps"],
            raw["status"],
            grade,
        )
    except (KeyError, TypeError, ValueError):
        return failed_result(role, title)


def _plural(count: int, noun: str) -> str:
    return f"{count} {noun}" + ("" if count == 1 else "s")


class RequirementsPlanner:
    role = "requirements"
    title = "Requirements and planning"

    def run(self, request: ReviewRequest) -> dict[str, Any]:
        found = request.of("deadline", "deliverable", "constraint")
        deadlines, deliverables, constraints = (request.of(k) for k in ("deadline", "deliverable", "constraint"))
        missing: list[str] = []
        steps: list[str] = []
        if deadlines:
            steps.append(f"Record the deadline from line {deadlines[0]['line']}.")
            if not any(_TIMEZONE.search(d["text"]) for d in deadlines):
                missing.append("Deadline timezone not stated.")
                steps.append("Confirm the timezone for the deadline.")
        else:
            missing.append("No submission date found.")
            steps.append("Find the submission date in the original brief, module page or handbook.")
        if deliverables:
            steps += [f"Plan a task for the deliverable on line {d['line']}." for d in deliverables[:5]]
        else:
            missing.append("No deliverables found.")
            steps.append("List the required deliverables from the original brief.")
        if constraints:
            steps.append(f"Check {_plural(len(constraints), 'constraint')} before starting work.")
        return role_result(
            self.role,
            self.title,
            f"Found {_plural(len(found), 'possible requirement')} in {request.label()}.",
            [item(f["kind"].capitalize(), f["line"], f["text"]) for f in found],
            missing,
            steps,
        )


class AssessmentAnalyst:
    role = "assessment"
    title = "Assessment and rubric"

    def run(self, request: ReviewRequest) -> dict[str, Any]:
        found = request.of("assessment")
        missing: list[str] = []
        steps: list[str] = []
        if found:
            steps.append("Map each weight to a deliverable before planning marks.")
            percents = [float(p) for f in found for p in _PERCENT.findall(f["text"])]
            total = sum(percents)
            if percents and abs(total - 100) > 0.01:
                missing.append(f"Percentages found add up to {total:g}%, not 100%.")
                steps.append("Check whether rubric rows are missing.")
        else:
            missing.append("No rubric weights or marks found.")
            steps.append("Find the marking criteria in the module handbook or ask the module team.")
        return role_result(
            self.role,
            self.title,
            f"Found {_plural(len(found), 'assessment match')} in {request.label()}.",
            [item("Assessment", f["line"], f["text"]) for f in found],
            missing,
            steps,
        )


class EvidenceGrader:
    role = "grader"
    title = "Evidence check"
    _CHECKS = (
        ("deadline", "Deadline evidence", "deadline"),
        ("deliverable", "Deliverable evidence", "deliverable"),
        ("assessment", "Rubric evidence", "rubric"),
    )

    def run(self, request: ReviewRequest, results: Sequence[dict[str, Any]]) -> dict[str, Any]:
        items: list[dict[str, Any]] = []
        missing: list[str] = []
        for kind, label, noun in self._CHECKS:
            first = next(iter(request.of(kind)), None)
            if first:
                items.append(item(label, first["line"], first["text"]))
            else:
                missing.append(f"No {noun} evidence found.")
        for result in results:
            if result["status"] != "ok":
                missing.append(f"{result['title']} did not complete, so its results were not checked.")
                continue
            for cited in result["items"]:
                line = cited["line"]
                if line is not None and not 1 <= line <= request.line_count:
                    missing.append(f"{result['title']} cites line {line}, which is outside the brief.")
        if request.truncated:
            missing.append("Some lines or matches were shortened or omitted, so evidence may be incomplete.")
        steps = ["Resolve the evidence gaps before relying on this review."] if missing else []
        steps.append("Grading needs a submission. None was provided.")
        return role_result(
            self.role,
            self.title,
            "Ungraded: no submission was provided, so no score or marks are given. "
            f"Evidence found for {len(items)} of {len(self._CHECKS)} checks.",
            items,
            missing,
            steps,
            grade={"status": "ungraded", "reason": "No submission provided", "score": None},
        )

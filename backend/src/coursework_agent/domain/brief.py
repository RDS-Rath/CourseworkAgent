from __future__ import annotations

import hashlib
import re
import unicodedata
from typing import Any

from coursework_agent.domain.errors import ValidationError

MAX_BRIEF_BYTES = 256 * 1024
MAX_FINDINGS = 80
MAX_QUOTE_CHARS = 500
SUPPORTED_EXTENSIONS = frozenset({"txt", "md"})

_MONTH = (
    r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?"
    r"|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
)
_DATE = re.compile(
    r"\b\d{4}-\d{2}-\d{2}\b"
    r"|\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b"
    rf"|\b\d{{1,2}}(?:st|nd|rd|th)?\s+(?:of\s+)?{_MONTH}\b"
    rf"|\b{_MONTH}\.?\s+\d{{1,2}}(?:st|nd|rd|th)?\b"
    r"|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b"
    r"|\b\d{1,2}:\d{2}\b"
    r"|\b\d{1,2}\s?(?:am|pm)\b",
    re.IGNORECASE,
)
_DEADLINE_WORD = re.compile(r"\b(?:due|deadline|hand[- ]?in|submission|submit(?:ted)?)\b", re.IGNORECASE)
_DELIVERABLE_HEADING = re.compile(r"\bdeliverables?\b", re.IGNORECASE)
_DELIVERABLE_ACTION = re.compile(
    r"\b(?:submit|upload|hand[- ]?in|provide|produce|deliver)\b[^.\n]{0,500}?"
    r"(?:\b(?:report|code|notebook|archive|zip|pdf|docx|file|files|presentation|slides|repository"
    r"|essay|poster|document|dataset)\b|\.(?:py|ipynb|zip|pdf|docx|md|txt|csv|java|cpp|c|js|ts)\b)",
    re.IGNORECASE,
)
_CONSTRAINT = re.compile(
    r"\bmust\b|\bshall not\b|\bdo not\b|\bnot allowed\b|\bprohibited\b"
    r"|\b\d[\d,]*\s+words?\b|\bword[ -]?(?:limit|count)\b",
    re.IGNORECASE,
)
_ASSESSMENT = re.compile(
    r"\b\d{1,3}(?:\.\d+)?\s?%"
    r"|\b\d+(?:\.\d+)?\s*(?:marks?|points?|pts)\b"
    r"|\b(?:weight(?:ing|ed)?|worth)\b[^\n]{0,500}\d",
    re.IGNORECASE,
)
_LINE_BREAK = re.compile(r"\r\n|\r|\n")


def _decode(filename: str, content: bytes) -> str:
    if not isinstance(filename, str) or not isinstance(content, (bytes, bytearray)):
        raise ValidationError("brief must be a filename and bytes")
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if extension not in SUPPORTED_EXTENSIONS:
        raise ValidationError("brief must be a .txt or .md file")
    if len(content) > MAX_BRIEF_BYTES:
        raise ValidationError(f"brief must be at most {MAX_BRIEF_BYTES} bytes")
    try:
        text = bytes(content).decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValidationError("brief is not valid UTF-8 text") from error
    if any(unicodedata.category(c) == "Cc" and c not in "\t\r\n" for c in text):
        raise ValidationError("brief contains binary or control characters")
    if not text.strip():
        raise ValidationError("brief contains no text")
    return text


def _split_lines(text: str) -> list[str]:
    lines = _LINE_BREAK.split(text)
    if len(lines) > 1 and lines[-1] == "":
        lines.pop()
    return lines


def _kinds(line: str) -> list[str]:
    kinds = []
    if _DEADLINE_WORD.search(line) and _DATE.search(line):
        kinds.append("deadline")
    if _DELIVERABLE_HEADING.search(line) or _DELIVERABLE_ACTION.search(line):
        kinds.append("deliverable")
    if _CONSTRAINT.search(line):
        kinds.append("constraint")
    if _ASSESSMENT.search(line):
        kinds.append("assessment")
    return kinds


def extract_brief(filename: str, content: bytes) -> dict[str, Any]:
    lines = _split_lines(_decode(filename, content))
    findings: list[dict[str, Any]] = []
    truncated = False
    for number, line in enumerate(lines, start=1):
        for kind in _kinds(line):
            if len(findings) >= MAX_FINDINGS:
                truncated = True
                break
            if len(line) > MAX_QUOTE_CHARS:
                truncated = True
            findings.append({"kind": kind, "line": number, "text": line[:MAX_QUOTE_CHARS]})
        if truncated and len(findings) >= MAX_FINDINGS:
            break
    return {
        "sha256": hashlib.sha256(bytes(content)).hexdigest(),
        "lineCount": len(lines),
        "findings": findings,
        "truncated": truncated,
    }

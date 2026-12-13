from __future__ import annotations

import hashlib
import re
import unicodedata
from html.parser import HTMLParser
from typing import Any

from coursework_agent.domain.errors import ValidationError

MAX_BRIEF_BYTES = 256 * 1024
MAX_FINDINGS = 80
MAX_QUOTE_CHARS = 500
_HTML_EXTENSIONS = frozenset({"html", "htm"})
SUPPORTED_EXTENSIONS = frozenset({"txt", "md"}) | _HTML_EXTENSIONS
_SKIPPED_TAGS = frozenset({"head", "script", "style", "template"})
_BLOCK_TAGS = frozenset(
    "html body address article aside blockquote br caption dd details dl dt div fieldset figcaption figure"
    " footer form h1 h2 h3 h4 h5 h6 header hr legend li main nav ol p pre section summary table tbody td"
    " tfoot th thead tr ul".split()
)
_SPACE = re.compile(r"\s+")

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
_NOT = r"(?<!not )(?<!n['’]t )(?<!no )"
_ENSURE = r"^[\s>*+\-\d.)#\"“'(]*(?:please\s+)?ensure\b"
_REQUIRED = (
    r"\bmust\b(?!\s+not\b)"
    rf"|{_NOT}\bneeds? to\b|{_NOT}\brequired to\b|{_NOT}\bha(?:ve|s) to\b"
)
_CONSTRAINT = re.compile(
    r"\bmust\b|\bshall not\b|\bdo not\b(?!\s+(?:need|have)\b)|\bnot allowed\b|\bprohibited\b"
    rf"|{_NOT}\bneeds? to\b|{_NOT}\brequired to\b|{_NOT}\bha(?:ve|s) to\b|{_ENSURE}"
    r"|\b\d[\d,]*\s+words?\b|\bword[ -]?(?:limit|count)\b",
    re.IGNORECASE,
)
_REQUIRED_RE = re.compile(rf"{_REQUIRED}|{_ENSURE}", re.IGNORECASE)
_DELIVERABLE_NOUN = re.compile(
    r"\b(?:report|essay|presentation|slides|poster|notebook|portfolio|dissertation|archive|zip file)\b",
    re.IGNORECASE,
)
_ASSESSMENT = re.compile(
    r"\b\d{1,3}(?:\.\d+)?\s?%"
    r"|\b\d+(?:\.\d+)?\s*(?:marks?|points?|pts)\b"
    r"|\b(?:weight(?:ing|ed)?|worth)\b[^\n]{0,500}\d",
    re.IGNORECASE,
)
_LINE_BREAK = re.compile(r"\r\n|\r|\n")


def _extension(filename: str) -> str:
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def _decode(filename: str, content: bytes) -> str:
    if not isinstance(filename, str) or not isinstance(content, (bytes, bytearray)):
        raise ValidationError("brief must be a filename and bytes")
    if _extension(filename) not in SUPPORTED_EXTENSIONS:
        raise ValidationError("brief must be a .txt, .md, .html or .htm file")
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


class _HtmlBlocks(HTMLParser):
    """Collect visible text blocks with the source line where each block starts."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[tuple[int, str]] = []
        self._skip: dict[str, int] = {}
        self._parts: list[str] = []
        self._line = 0

    def flush(self) -> None:
        text = _SPACE.sub(" ", "".join(self._parts)).strip()
        if text:
            self.blocks.append((self._line, text))
        self._parts = []
        self._line = 0

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        if tag == "body":
            self._skip.pop("head", None)
        if tag in _SKIPPED_TAGS:
            self._skip[tag] = self._skip.get(tag, 0) + 1
        elif tag in _BLOCK_TAGS:
            self.flush()

    def handle_endtag(self, tag: str) -> None:
        if tag in _SKIPPED_TAGS:
            depth = self._skip.get(tag, 0)
            if depth > 1:
                self._skip[tag] = depth - 1
            else:
                self._skip.pop(tag, None)
        elif tag in _BLOCK_TAGS:
            self.flush()

    def handle_data(self, data: str) -> None:
        if self._skip:
            return
        if not self._line and data.strip():
            leading = data[: len(data) - len(data.lstrip())]
            self._line = self.getpos()[0] + leading.count("\n")
        self._parts.append(data)


def _html_segments(text: str) -> list[tuple[int, str]]:
    parser = _HtmlBlocks()
    try:
        parser.feed(_LINE_BREAK.sub("\n", text))
        parser.close()
    except Exception as error:
        raise ValidationError("brief is not valid HTML") from error
    parser.flush()
    if not parser.blocks:
        raise ValidationError("brief contains no text")
    return parser.blocks


def _kinds(line: str) -> list[str]:
    kinds = []
    if _DEADLINE_WORD.search(line) and _DATE.search(line):
        kinds.append("deadline")
    if (
        _DELIVERABLE_HEADING.search(line)
        or _DELIVERABLE_ACTION.search(line)
        or (_REQUIRED_RE.search(line) and _DELIVERABLE_NOUN.search(line))
    ):
        kinds.append("deliverable")
    if _CONSTRAINT.search(line):
        kinds.append("constraint")
    if _ASSESSMENT.search(line):
        kinds.append("assessment")
    return kinds


def read_segments(filename: str, content: bytes) -> tuple[str, int, list[tuple[int, str]]]:
    """Return (sha256 of raw bytes, source line count, all visible (start line, text) segments)."""
    text = _decode(filename, content)
    lines = _split_lines(text)
    segments = _html_segments(text) if _extension(filename) in _HTML_EXTENSIONS else list(enumerate(lines, start=1))
    return hashlib.sha256(bytes(content)).hexdigest(), len(lines), segments


def extract_brief(filename: str, content: bytes) -> dict[str, Any]:
    sha256, line_count, segments = read_segments(filename, content)
    findings: list[dict[str, Any]] = []
    truncated = False
    for number, line in segments:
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
        "sha256": sha256,
        "lineCount": line_count,
        "findings": findings,
        "truncated": truncated,
    }

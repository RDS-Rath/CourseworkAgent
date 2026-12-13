from __future__ import annotations

import uuid
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from typing import Any, Literal

from coursework_agent.domain.errors import ValidationError

MAX_SIZE_BYTES = 10 * 1024 * 1024
ALLOWED_EXTENSIONS = frozenset({"pdf", "docx", "txt", "md", "html", "htm", "zip"})
MAX_TEXT_LENGTH = 200
MAX_FILENAME_LENGTH = 255

Status = Literal["pending", "uploaded"]


@dataclass(frozen=True, slots=True)
class Assignment:
    id: str
    title: str
    module: str
    filename: str
    size: int
    createdAt: str
    status: Status
    university: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def context(self) -> dict[str, str]:
        return {"title": self.title, "module": self.module, "university": self.university}

    def same_request(self, other: Assignment) -> bool:
        return (self.id, self.title, self.module, self.university, self.filename, self.size) == (
            other.id,
            other.title,
            other.module,
            other.university,
            other.filename,
            other.size,
        )


def is_valid_assignment_id(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        parsed = uuid.UUID(value)
    except ValueError:
        return False
    return parsed.version == 4 and str(parsed) == value


def _text(payload: dict[str, Any], name: str, limit: int = MAX_TEXT_LENGTH) -> str:
    value = payload.get(name)
    if not isinstance(value, str):
        raise ValidationError(f"{name} must be a string")
    value = value.strip()
    if not value or len(value) > limit:
        raise ValidationError(f"{name} must be 1-{limit} characters")
    if any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise ValidationError(f"{name} contains control characters")
    return value


def _optional_text(payload: dict[str, Any], name: str) -> str:
    if payload.get(name) is None:
        return ""
    value = payload[name]
    if not isinstance(value, str):
        raise ValidationError(f"{name} must be a string")
    return _text(payload, name) if value.strip() else ""


def _filename(payload: dict[str, Any]) -> str:
    value = _text(payload, "filename", MAX_FILENAME_LENGTH)
    if "/" in value or "\\" in value:
        raise ValidationError("filename is invalid")
    extension = value.rsplit(".", 1)[-1].lower() if "." in value else ""
    if extension not in ALLOWED_EXTENSIONS:
        raise ValidationError(
            "filename must end with one of: " + ", ".join(f".{e}" for e in sorted(ALLOWED_EXTENSIONS))
        )
    return value


def new_assignment(payload: object) -> Assignment:
    if not isinstance(payload, dict):
        raise ValidationError("body must be a JSON object")
    assignment_id = payload.get("id")
    if not is_valid_assignment_id(assignment_id):
        raise ValidationError("id must be a lowercase UUID v4")
    size = payload.get("size")
    if isinstance(size, bool) or not isinstance(size, int):
        raise ValidationError("size must be an integer")
    if size < 1 or size > MAX_SIZE_BYTES:
        raise ValidationError(f"size must be between 1 and {MAX_SIZE_BYTES} bytes")
    return Assignment(
        id=assignment_id,
        title=_text(payload, "title"),
        module=_text(payload, "module"),
        filename=_filename(payload),
        size=size,
        createdAt=datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        status="pending",
        university=_optional_text(payload, "university"),
    )

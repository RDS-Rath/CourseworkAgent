from __future__ import annotations

from typing import Any, Protocol

from coursework_agent.domain.assignments import Assignment
from coursework_agent.domain.knowledge import KnowledgeIndex


class TokenVerifier(Protocol):
    def verify(self, token: str) -> str:
        """Return the tenant (subject) for a valid access token or raise UnauthorizedError."""


class AssignmentRepository(Protocol):
    def get(self, owner: str, assignment_id: str) -> Assignment | None: ...

    def list(self, owner: str) -> list[Assignment]: ...

    def create(self, owner: str, assignment: Assignment) -> bool:
        """Conditionally insert; return False if the id already exists."""

    def mark_uploaded(self, owner: str, assignment_id: str) -> bool:
        """Conditionally move pending -> uploaded; return False if not pending."""


class CompletionProvider(Protocol):
    def complete(self, role: str, prompt: str) -> str:
        """Return plain markdown for one role's prompt. Raise ProviderError on any failure."""


class KnowledgeStore(Protocol):
    def add(self, scope: tuple[str, str, str], index: KnowledgeIndex) -> None:
        """Store an immutable index for (owner, assignment, run); raise ConflictError if present."""

    def get(self, scope: tuple[str, str, str]) -> KnowledgeIndex | None: ...


class UploadStorage(Protocol):
    def create_upload(self, owner: str, assignment: Assignment) -> dict[str, Any]:
        """Return {'url': str, 'fields': dict} for a short-lived, exact-key, exact-size POST."""

    def object_size(self, owner: str, assignment_id: str) -> int | None:
        """Return stored object size or None if absent."""

    def read_upload(self, owner: str, assignment: Assignment) -> bytes:
        """Read exactly the number of bytes declared at intake."""

from __future__ import annotations

import threading

from coursework_agent.application.errors import ConflictError
from coursework_agent.domain.knowledge import KnowledgeIndex


class InMemoryKnowledgeStore:
    """Process-local store. An index for an (owner, assignment, run) scope can be added once and never replaced."""

    def __init__(self) -> None:
        self._items: dict[tuple[str, str, str], KnowledgeIndex] = {}
        self._lock = threading.Lock()

    def add(self, scope: tuple[str, str, str], index: KnowledgeIndex) -> None:
        with self._lock:
            if scope in self._items:
                raise ConflictError("knowledge for this run already exists")
            self._items[scope] = index

    def get(self, scope: tuple[str, str, str]) -> KnowledgeIndex | None:
        with self._lock:
            return self._items.get(scope)

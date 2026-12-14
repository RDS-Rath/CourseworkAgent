from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from coursework_agent.application.errors import NotFoundError
from coursework_agent.domain import knowledge
from coursework_agent.domain.errors import ValidationError

MAX_SOURCES = 20


@dataclass(frozen=True, slots=True)
class SourceRecord:
    """One pre-indexed source authorized for a tenant and assignment."""

    tenant_id: str
    assignment_id: str
    source_id: str
    filename: str
    index: knowledge.KnowledgeIndex


class SourceCollection:
    """Reusable tenant- and assignment-scoped multi-document retrieval.

    Built only from already-authorized, pre-indexed source records. Every
    record must match the collection tenant and assignment exactly; anything
    else is rejected rather than filtered, so scope errors cannot pass silently.
    """

    def __init__(self, tenant_id: str, assignment_id: str, records: list[SourceRecord]) -> None:
        if not tenant_id or not isinstance(tenant_id, str):
            raise ValidationError("tenant id must be a non-empty string")
        if not assignment_id or not isinstance(assignment_id, str):
            raise ValidationError("assignment id must be a non-empty string")
        if len(records) > MAX_SOURCES:
            raise ValidationError(f"at most {MAX_SOURCES} sources per collection")
        seen: set[str] = set()
        for record in records:
            if record.tenant_id != tenant_id:
                raise ValidationError("source belongs to a different tenant")
            if record.assignment_id != assignment_id:
                raise ValidationError("source belongs to a different assignment")
            if not record.source_id or record.source_id in seen:
                raise ValidationError("source ids must be non-empty and unique")
            if not record.filename:
                raise ValidationError("source filename must be non-empty")
            seen.add(record.source_id)
        self.tenant_id = tenant_id
        self.assignment_id = assignment_id
        self._records = tuple(sorted(records, key=lambda r: r.source_id))
        self._by_id = {r.source_id: r for r in self._records}

    @property
    def sources(self) -> list[dict[str, Any]]:
        return [
            {"sourceId": r.source_id, "filename": r.filename, "sourceSha256": r.index.sha256}
            for r in self._records
        ]

    def search(self, query: object, limit: object = None) -> dict[str, Any]:
        count = knowledge.validate_limit(limit)
        terms = knowledge.validate_query(query)
        merged: list[tuple[float, str, str, dict[str, Any]]] = []
        for record in self._records:
            for hit in knowledge.search(record.index, " ".join(terms), count)["hits"]:
                provenance = {
                    "id": hit["id"],
                    "sourceId": record.source_id,
                    "filename": record.filename,
                    "sourceSha256": record.index.sha256,
                    "line": hit["line"],
                    "score": hit["score"],
                    "text": hit["text"],
                }
                merged.append((hit["score"], record.source_id, hit["id"], provenance))
        merged.sort(key=lambda h: (-h[0], h[1], h[2]))
        return {
            "hits": [h[3] for h in merged[:count]],
            "sourceCount": len(self._records),
            "truncated": any(r.index.truncated for r in self._records),
        }

    def open_chunk(self, source_id: object, chunk_id: object) -> dict[str, Any]:
        record = self._by_id.get(source_id) if isinstance(source_id, str) else None
        if record is None:
            raise NotFoundError("source not found")
        chunk = knowledge.open_chunk(record.index, chunk_id)
        if chunk is None:
            raise NotFoundError("chunk not found")
        return {
            **chunk,
            "sourceId": record.source_id,
            "filename": record.filename,
            "sourceSha256": record.index.sha256,
        }

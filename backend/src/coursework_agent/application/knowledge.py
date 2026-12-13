from __future__ import annotations

from typing import Any

from coursework_agent.application.errors import NotFoundError
from coursework_agent.application.grants import KNOWLEDGE_TOOLS, GrantSigner, validate_scope
from coursework_agent.application.ports import KnowledgeStore
from coursework_agent.domain import knowledge
from coursework_agent.domain.brief import read_segments


class KnowledgeService:
    """Index a brief once per (owner, assignment, run) and serve grant-scoped search and open."""

    def __init__(self, store: KnowledgeStore, signer: GrantSigner) -> None:
        self._store = store
        self._signer = signer

    def ingest(self, owner: str, assignment_id: str, run_id: str, filename: str, content: bytes) -> dict[str, Any]:
        scope = validate_scope(owner, assignment_id, run_id)
        sha256, line_count, segments = read_segments(filename, content)
        index = knowledge.build_index(sha256, line_count, segments)
        self._store.add(scope, index)
        return {
            "sourceSha256": sha256,
            "lineCount": line_count,
            "chunkCount": len(index.chunks),
            "truncated": index.truncated,
        }

    def granted_tools(self, token: object) -> list[str]:
        return sorted(self._signer.verify(token).tools & KNOWLEDGE_TOOLS)

    def search(self, token: object, query: object, limit: object = None) -> dict[str, Any]:
        return knowledge.search(self._index(token, "knowledge.search"), query, limit)

    def open_chunk(self, token: object, chunk_id: object) -> dict[str, Any]:
        chunk = knowledge.open_chunk(self._index(token, "knowledge.open"), chunk_id)
        if chunk is None:
            raise NotFoundError("chunk not found")
        return chunk

    def _index(self, token: object, tool: str) -> knowledge.KnowledgeIndex:
        grant = self._signer.verify(token)
        grant.require(tool)
        index = self._store.get(grant.scope)
        if index is None:
            raise NotFoundError("knowledge not found")
        return index

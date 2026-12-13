from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from coursework_agent.application.errors import ToolError
from coursework_agent.application.mcp import McpSession
from coursework_agent.domain.generation import clip
from coursework_agent.domain.knowledge import tokenize

MAX_QUERY_TERMS = 24
SOURCE_TEXT_LIMIT = 800


def query_from(text: str) -> str:
    return " ".join(list(dict.fromkeys(tokenize(text)))[:MAX_QUERY_TERMS])


@dataclass(frozen=True, slots=True)
class Source:
    label: str
    id: str
    line: int
    text: str


class Evidence:
    """Labelled sources retrieved through MCP. Labels are stable within a run and ordered by first registration."""

    def __init__(self) -> None:
        self._by_id: dict[str, Source] = {}
        self._by_label: dict[str, Source] = {}

    def add(self, chunk: dict[str, Any]) -> Source:
        known = self._by_id.get(chunk["id"])
        if known:
            return known
        source = Source(f"S{len(self._by_id) + 1}", chunk["id"], chunk["line"], chunk["text"])
        self._by_id[source.id] = source
        self._by_label[source.label] = source
        return source

    def get(self, label: str) -> Source | None:
        return self._by_label.get(label)

    def labels(self) -> list[str]:
        return list(self._by_label)

    def sources(self, labels: list[str] | None = None) -> list[Source]:
        if labels is None:
            return list(self._by_label.values())
        return [self._by_label[label] for label in labels if label in self._by_label]

    def for_line(self, line: int) -> list[str]:
        return [s.label for s in self._by_label.values() if s.line == line]

    def render(self, labels: list[str] | None = None) -> str:
        """One JSON-quoted line per source so brief text can never break out of the prompt structure."""
        return "\n".join(
            f"{s.label} | line {s.line} | {json.dumps(clip(s.text, SOURCE_TEXT_LIMIT), ensure_ascii=True)}"
            for s in self.sources(labels)
        )


class KnowledgeClient:
    """Speaks JSON-RPC to an McpSession. Scope is fixed by the session's grant."""

    def __init__(self, session: McpSession) -> None:
        self._session = session
        self._next_id = 0
        self.calls: list[dict[str, Any]] = []

    def start(self) -> None:
        init = self._rpc("initialize", {
            "protocolVersion": "2025-06-18",
            "capabilities": {},
            "clientInfo": {"name": "coursework-agent-pipeline", "version": "0.1.0"},
        })
        if "tools" not in init.get("capabilities", {}):
            raise ToolError("knowledge server has no tools")
        self._session.handle({"jsonrpc": "2.0", "method": "notifications/initialized"})
        names = {tool["name"] for tool in self._rpc("tools/list", {}).get("tools", [])}
        if not {"knowledge.search", "knowledge.open"} <= names:
            raise ToolError("knowledge tools are not granted")

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        query = query_from(query)
        if not query:
            return []
        data = self._tool("knowledge.search", {"query": query, "limit": limit})
        self.calls.append({"tool": "knowledge.search", "hits": len(data["hits"])})
        return data["hits"]

    def open(self, chunk_id: str) -> dict[str, Any]:
        data = self._tool("knowledge.open", {"id": chunk_id})
        self.calls.append({"tool": "knowledge.open", "line": data["line"]})
        return data

    def _tool(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        result = self._rpc("tools/call", {"name": name, "arguments": arguments})
        if result.get("isError") or not isinstance(result.get("structuredContent"), dict):
            raise ToolError(f"{name} failed")
        return result["structuredContent"]

    def _rpc(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        self._next_id += 1
        response = self._session.handle({"jsonrpc": "2.0", "id": self._next_id, "method": method, "params": params})
        if not isinstance(response, dict) or "result" not in response or response.get("id") != self._next_id:
            raise ToolError(f"{method} failed")
        return response["result"]

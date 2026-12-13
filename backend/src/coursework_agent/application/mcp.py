from __future__ import annotations

import json
import logging
from typing import Any

from coursework_agent.application.errors import NotFoundError, UnauthorizedError
from coursework_agent.application.knowledge import KnowledgeService
from coursework_agent.domain.errors import ValidationError
from coursework_agent.domain.knowledge import CHUNK_ID_PATTERN, MAX_QUERY_CHARS, MAX_RESULTS

logger = logging.getLogger(__name__)

PROTOCOL_VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
SERVER_INFO = {"name": "coursework-agent-knowledge", "version": "0.1.0"}

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603
ACCESS_DENIED = -32001
NOT_INITIALIZED = -32002

TOOLS: dict[str, dict[str, Any]] = {
    "knowledge.search": {
        "name": "knowledge.search",
        "title": "Search brief",
        "description": (
            "BM25 keyword search over the indexed brief for this run. "
            "Returns bounded chunks with stable ids and source line numbers."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "minLength": 1, "maxLength": MAX_QUERY_CHARS},
                "limit": {"type": "integer", "minimum": 1, "maximum": MAX_RESULTS},
            },
            "required": ["query"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False},
    },
    "knowledge.open": {
        "name": "knowledge.open",
        "title": "Open chunk",
        "description": "Open one chunk by id, with the ids of its neighbouring chunks.",
        "inputSchema": {
            "type": "object",
            "properties": {"id": {"type": "string", "pattern": CHUNK_ID_PATTERN}},
            "required": ["id"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False},
    },
}
_ALLOWED_ARGS = {"knowledge.search": {"query", "limit"}, "knowledge.open": {"id"}}


class _RpcError(Exception):
    def __init__(self, code: int, message: str) -> None:
        self.code = code
        self.message = message


def _valid_id(value: object) -> bool:
    return isinstance(value, (str, int)) and not isinstance(value, bool)


def _reject_constant(name: str) -> Any:
    raise ValueError(name)


class McpSession:
    """One MCP connection bound to one grant token. Scope comes from the grant, never from client input."""

    def __init__(self, service: KnowledgeService, token: str) -> None:
        self._service = service
        self._token = token
        self._initialize_seen = False
        self._ready = False

    def handle_line(self, line: str) -> str | None:
        try:
            message = json.loads(line, parse_constant=_reject_constant)
        except (ValueError, RecursionError):
            return self.dump(self.error(None, PARSE_ERROR, "Parse error"))
        response = self.handle(message)
        return None if response is None else self.dump(response)

    def handle(self, message: object) -> dict[str, Any] | None:
        if not isinstance(message, dict):
            return self.error(None, INVALID_REQUEST, "Invalid Request")
        is_request = "id" in message
        request_id = message.get("id")
        method = message.get("method")
        if is_request and not _valid_id(request_id):
            return self.error(None, INVALID_REQUEST, "Invalid Request")
        if message.get("jsonrpc") != "2.0" or not isinstance(method, str):
            return self.error(request_id, INVALID_REQUEST, "Invalid Request") if is_request else None
        params = message.get("params", {})
        if not is_request:
            if method == "notifications/initialized" and self._initialize_seen:
                self._ready = True
            return None
        try:
            if not isinstance(params, dict):
                raise _RpcError(INVALID_PARAMS, "params must be an object")
            return {"jsonrpc": "2.0", "id": request_id, "result": self._dispatch(method, params)}
        except _RpcError as error:
            return self.error(request_id, error.code, error.message)
        except Exception as error:
            logger.error("mcp dispatch failed: %s", type(error).__name__)
            return self.error(request_id, INTERNAL_ERROR, "Internal error")

    @staticmethod
    def error(request_id: object, code: int, message: str) -> dict[str, Any]:
        return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}

    @staticmethod
    def dump(response: dict[str, Any]) -> str:
        return json.dumps(response, separators=(",", ":"))

    def _dispatch(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        if method == "ping":
            return {}
        if method == "initialize":
            return self._initialize(params)
        if method not in {"tools/list", "tools/call"}:
            raise _RpcError(METHOD_NOT_FOUND, "Method not found")
        if not self._ready:
            raise _RpcError(NOT_INITIALIZED, "Server not initialized")
        return self._list_tools(params) if method == "tools/list" else self._call_tool(params)

    def _initialize(self, params: dict[str, Any]) -> dict[str, Any]:
        if self._initialize_seen:
            raise _RpcError(INVALID_REQUEST, "Already initialized")
        version, capabilities, client = params.get("protocolVersion"), params.get("capabilities"), params.get("clientInfo")
        if (
            not isinstance(version, str)
            or not isinstance(capabilities, dict)
            or not isinstance(client, dict)
            or not isinstance(client.get("name"), str)
        ):
            raise _RpcError(INVALID_PARAMS, "protocolVersion, capabilities and clientInfo.name are required")
        self._initialize_seen = True
        return {
            "protocolVersion": version if version in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": SERVER_INFO,
        }

    def _granted(self) -> list[str]:
        try:
            return self._service.granted_tools(self._token)
        except UnauthorizedError:
            raise _RpcError(ACCESS_DENIED, "Access denied") from None

    def _list_tools(self, params: dict[str, Any]) -> dict[str, Any]:
        if set(params) - {"cursor", "_meta"} or not isinstance(params.get("cursor", ""), str):
            raise _RpcError(INVALID_PARAMS, "Invalid tools/list params")
        return {"tools": [TOOLS[name] for name in self._granted()]}

    def _call_tool(self, params: dict[str, Any]) -> dict[str, Any]:
        if set(params) - {"name", "arguments", "_meta"}:
            raise _RpcError(INVALID_PARAMS, "Invalid tools/call params")
        name, arguments = params.get("name"), params.get("arguments", {})
        if not isinstance(name, str) or name not in TOOLS:
            raise _RpcError(INVALID_PARAMS, "Unknown tool")
        if not isinstance(arguments, dict) or set(arguments) - _ALLOWED_ARGS[name]:
            raise _RpcError(INVALID_PARAMS, "Invalid tool arguments")
        try:
            if name == "knowledge.search":
                if "query" not in arguments:
                    raise ValidationError("query is required")
                data = self._service.search(self._token, arguments["query"], arguments.get("limit"))
            else:
                if "id" not in arguments:
                    raise ValidationError("id is required")
                data = self._service.open_chunk(self._token, arguments["id"])
        except UnauthorizedError:
            raise _RpcError(ACCESS_DENIED, "Access denied") from None
        except ValidationError as error:
            raise _RpcError(INVALID_PARAMS, str(error)) from None
        except NotFoundError as error:
            return {"content": [{"type": "text", "text": str(error)}], "isError": True}
        return {
            "content": [{"type": "text", "text": json.dumps(data, separators=(",", ":"))}],
            "structuredContent": data,
            "isError": False,
        }

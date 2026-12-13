from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import re
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass

from coursework_agent.application.errors import UnauthorizedError
from coursework_agent.domain.assignments import is_valid_assignment_id
from coursework_agent.domain.errors import ValidationError

KNOWLEDGE_TOOLS = frozenset({"knowledge.search", "knowledge.open"})
MAX_TTL_SECONDS = 3600
MIN_SECRET_BYTES = 32
MAX_TOKEN_CHARS = 2048
_RUN_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_DENIED = "access denied"

Scope = tuple[str, str, str]


def validate_scope(owner: object, assignment_id: object, run_id: object) -> Scope:
    if not isinstance(owner, str) or not 1 <= len(owner) <= 128 or any(ord(c) < 32 or ord(c) == 127 for c in owner):
        raise ValidationError("owner is invalid")
    if not is_valid_assignment_id(assignment_id):
        raise ValidationError("assignment id must be a lowercase UUID v4")
    if not isinstance(run_id, str) or not _RUN_ID.match(run_id):
        raise ValidationError("run id must be 1-64 letters, digits, underscores or hyphens")
    return owner, assignment_id, run_id


@dataclass(frozen=True, slots=True)
class Grant:
    owner: str
    assignment_id: str
    run_id: str
    tools: frozenset[str]
    expires_at: int

    @property
    def scope(self) -> Scope:
        return self.owner, self.assignment_id, self.run_id

    def require(self, tool: str) -> None:
        if tool not in self.tools:
            raise UnauthorizedError(_DENIED)


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class GrantSigner:
    """Issue and verify short-lived HMAC-signed grants scoped to one owner, assignment, run and tool set."""

    def __init__(self, secret: bytes, clock: Callable[[], float] = time.time) -> None:
        if not isinstance(secret, (bytes, bytearray)) or len(secret) < MIN_SECRET_BYTES:
            raise ValueError(f"grant secret must be at least {MIN_SECRET_BYTES} bytes")
        self._secret = bytes(secret)
        self._clock = clock

    def _sign(self, payload: str) -> str:
        return _b64(hmac.new(self._secret, payload.encode("ascii"), hashlib.sha256).digest())

    def issue(
        self,
        owner: str,
        assignment_id: str,
        run_id: str,
        tools: Iterable[str],
        ttl_seconds: int,
    ) -> str:
        validate_scope(owner, assignment_id, run_id)
        names = sorted(set(tools))
        if not names or not KNOWLEDGE_TOOLS.issuperset(names):
            raise ValidationError("tools must be a non-empty subset of the knowledge tools")
        if isinstance(ttl_seconds, bool) or not isinstance(ttl_seconds, int) or not 1 <= ttl_seconds <= MAX_TTL_SECONDS:
            raise ValidationError(f"ttl must be 1-{MAX_TTL_SECONDS} seconds")
        body = {
            "v": 1,
            "sub": owner,
            "asg": assignment_id,
            "run": run_id,
            "tools": names,
            "exp": int(self._clock()) + ttl_seconds,
        }
        payload = _b64(json.dumps(body, separators=(",", ":"), sort_keys=True).encode())
        return f"{payload}.{self._sign(payload)}"

    def verify(self, token: object) -> Grant:
        try:
            if not isinstance(token, str) or len(token) > MAX_TOKEN_CHARS:
                raise ValueError
            payload, _, signature = token.partition(".")
            if not payload or not hmac.compare_digest(signature.encode("ascii"), self._sign(payload).encode("ascii")):
                raise ValueError
            body = json.loads(_unb64(payload))
            if not isinstance(body, dict) or set(body) != {"v", "sub", "asg", "run", "tools", "exp"} or body["v"] != 1:
                raise ValueError
            tools = body["tools"]
            exp = body["exp"]
            if (
                not isinstance(tools, list)
                or not tools
                or not all(isinstance(t, str) for t in tools)
                or not KNOWLEDGE_TOOLS.issuperset(tools)
                or isinstance(exp, bool)
                or not isinstance(exp, int)
            ):
                raise ValueError
            owner, assignment_id, run_id = validate_scope(body["sub"], body["asg"], body["run"])
        except (ValueError, TypeError, KeyError, UnicodeError, binascii.Error, ValidationError):
            raise UnauthorizedError(_DENIED) from None
        if int(self._clock()) >= exp:
            raise UnauthorizedError(_DENIED)
        return Grant(owner, assignment_id, run_id, frozenset(tools), exp)

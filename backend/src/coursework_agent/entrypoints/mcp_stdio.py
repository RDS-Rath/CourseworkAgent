from __future__ import annotations

import argparse
import os
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import TextIO

from coursework_agent.adapters.memory import InMemoryKnowledgeStore
from coursework_agent.application.errors import UnauthorizedError
from coursework_agent.application.grants import GrantSigner
from coursework_agent.application.knowledge import KnowledgeService
from coursework_agent.application.mcp import INVALID_REQUEST, McpSession
from coursework_agent.domain.brief import MAX_BRIEF_BYTES
from coursework_agent.domain.errors import DomainError

MAX_MESSAGE_BYTES = 64 * 1024


def serve(session: McpSession, stdin: TextIO, stdout: TextIO, max_bytes: int = MAX_MESSAGE_BYTES) -> None:
    """Newline-delimited JSON-RPC over stdio. Output carries only protocol messages."""
    while True:
        line = stdin.readline(max_bytes + 1)
        if not line:
            return
        if len(line) > max_bytes and not line.endswith("\n"):
            while (rest := stdin.readline(max_bytes + 1)) and not rest.endswith("\n"):
                pass
            reply = session.dump(session.error(None, INVALID_REQUEST, "Message too large"))
        elif not line.strip():
            continue
        else:
            reply = session.handle_line(line)
        if reply is not None:
            stdout.write(reply + "\n")
            stdout.flush()


def main(
    argv: Sequence[str] | None = None,
    env: Mapping[str, str] | None = None,
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
) -> int:
    env = os.environ if env is None else env
    parser = argparse.ArgumentParser(description="Serve one brief over MCP using the grant in KNOWLEDGE_GRANT.")
    parser.add_argument("--brief", required=True, type=Path, help="TXT, MD, HTML or HTM brief to index")
    args = parser.parse_args(argv)
    try:
        signer = GrantSigner(env.get("KNOWLEDGE_GRANT_SECRET", "").encode())
        grant = signer.verify(env.get("KNOWLEDGE_GRANT", ""))
        if args.brief.stat().st_size > MAX_BRIEF_BYTES:
            raise DomainError("brief is too large")
        service = KnowledgeService(InMemoryKnowledgeStore(), signer)
        service.ingest(grant.owner, grant.assignment_id, grant.run_id, args.brief.name, args.brief.read_bytes())
    except UnauthorizedError:
        print("error: grant is missing, invalid or expired", file=sys.stderr)
        return 2
    except (ValueError, OSError, DomainError) as error:
        print(f"error: {type(error).__name__}", file=sys.stderr)
        return 2
    serve(McpSession(service, env["KNOWLEDGE_GRANT"]), stdin or sys.stdin, stdout or sys.stdout)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

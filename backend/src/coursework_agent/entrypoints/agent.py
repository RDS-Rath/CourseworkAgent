from __future__ import annotations

import os
import uuid
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from coursework_agent.adapters.memory import InMemoryKnowledgeStore
from coursework_agent.adapters.openai_compatible import DEFAULT_DOTENV, hosted_provider_from_environment
from coursework_agent.application.errors import ProviderError
from coursework_agent.application.agent_tools import KnowledgeClient
from coursework_agent.application.generation import GenerationPipeline
from coursework_agent.application.grants import KNOWLEDGE_TOOLS, MAX_TTL_SECONDS, GrantSigner
from coursework_agent.application.knowledge import KnowledgeService
from coursework_agent.application.mcp import McpSession
from coursework_agent.application.ports import CompletionProvider
from coursework_agent.application.replies import Revision
from coursework_agent.domain.errors import DomainError

_OWNER = "local-run"


def run_hosted_generation(
    filename: str,
    content: bytes,
    *,
    consent: bool,
    env: Mapping[str, str] | None = None,
    dotenv_path: Path | None = DEFAULT_DOTENV,
    opener: Any = None,
) -> dict[str, Any]:
    """Explicit hosted entrypoint. Loads the root .env with process environment precedence and fails closed.

    consent must be True: it means the user agreed to send this brief and the generated drafts to the configured
    hosted provider. Any configuration problem returns a failed result before anything is sent.
    """
    try:
        provider = hosted_provider_from_environment(consent=consent, env=env, dotenv_path=dotenv_path, opener=opener)
    except ProviderError as error:
        trace = {"runId": None, "sourceSha256": None, "providerCalls": [], "toolCalls": [], "warnings": []}
        return {"status": "failed", "error": f"ProviderError: {error}"[:300], "artifacts": {}, "trace": trace}
    return run_generation(provider, filename, content)


def run_generation(
    provider: CompletionProvider, filename: str, content: bytes, *, revision: Revision | None = None,
) -> dict[str, Any]:
    """Run planner, author, critic, reviser and grader over one brief.

    Returns {"status": "complete" | "incomplete" | "failed", "artifacts": {...}, "trace": {...}} and, on failure,
    an "error" string. The provider is injected and receives only prompts; the brief is retrieved through scoped
    MCP tools backed by an in-memory index that lives for this call only.
    """
    run_id = uuid.uuid4().hex
    try:
        signer = GrantSigner(os.urandom(32))
        service = KnowledgeService(InMemoryKnowledgeStore(), signer)
        assignment_id = str(uuid.uuid4())
        summary = service.ingest(_OWNER, assignment_id, run_id, filename, content)
        token = signer.issue(_OWNER, assignment_id, run_id, KNOWLEDGE_TOOLS, MAX_TTL_SECONDS)
        client = KnowledgeClient(McpSession(service, token))
        client.start()
    except DomainError as error:
        trace = {"runId": run_id, "sourceSha256": None, "providerCalls": [], "toolCalls": [], "warnings": []}
        return {"status": "failed", "error": f"{type(error).__name__}: {error}"[:300], "artifacts": {}, "trace": trace}
    result = GenerationPipeline(provider, client, summary, revision=revision).run(filename, content)
    result["trace"]["runId"] = run_id
    return result

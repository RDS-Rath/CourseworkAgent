from __future__ import annotations

import json
import os
import re
import threading
import urllib.error
import urllib.request
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import urlsplit

from coursework_agent.application.errors import ProviderError
from coursework_agent.application.generation import REQUIRED_CALLS

PROVIDER_NAME = "openai-compatible"
DEFAULTS: dict[str, str] = {
    "CA_PROVIDER": "disabled",
    "CA_MODEL": "",
    "CA_API_URL": "",
    "CA_API_KEY": "",
    "CA_MAX_CALLS": "5",
    "CA_TIMEOUT_SECONDS": "180",
    "CA_MAX_OUTPUT_TOKENS": "6000",
}
MAX_RESPONSE_BYTES = 4 * 1024 * 1024
MAX_URL_CHARS = 2048


DEFAULT_DOTENV = Path(__file__).resolve().parents[4] / ".env"
MAX_DOTENV_BYTES = 64 * 1024


def parse_dotenv(text: str) -> dict[str, str]:
    """Parse KEY=VALUE lines. Never touches the filesystem; callers decide what text to pass."""
    values: dict[str, str] = {}
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("export "):
            line = line[7:].lstrip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip().strip("\"'")
    return values


def load_environment(env: Mapping[str, str] | None = None, dotenv_path: Path | None = DEFAULT_DOTENV) -> dict[str, str]:
    """Merge CA_* settings: values from the .env file first, then non-empty process environment values on top.

    A missing file is fine. Only the known CA_* keys are read and nothing from the file is ever logged.
    Pass dotenv_path=None to skip the file entirely.
    """
    process = os.environ if env is None else env
    merged: dict[str, str] = {}
    if dotenv_path is not None and dotenv_path.is_file():
        try:
            if dotenv_path.stat().st_size > MAX_DOTENV_BYTES:
                raise ProviderError(".env file is too large")
            merged.update(parse_dotenv(dotenv_path.read_text(encoding="utf-8-sig")))
        except (OSError, UnicodeError):
            raise ProviderError("could not read the .env file") from None
    merged = {key: value for key, value in merged.items() if key in DEFAULTS}
    merged.update({key: value for key, value in process.items() if key in DEFAULTS and value.strip()})
    return merged


def _integer(env: Mapping[str, str], key: str, low: int, high: int) -> int:
    raw = env.get(key, DEFAULTS[key]).strip()
    if not re.fullmatch(r"\d{1,6}", raw) or not low <= int(raw) <= high:
        raise ProviderError(f"{key} must be an integer from {low} to {high}")
    return int(raw)


@dataclass(frozen=True, slots=True)
class ProviderConfig:
    provider: str
    model: str
    api_url: str
    api_key: str = field(repr=False)
    max_calls: int
    timeout_seconds: int
    max_output_tokens: int

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> ProviderConfig:
        """Defaults match .env.example; values in env (for example the process environment) override them."""
        return cls(
            provider=env.get("CA_PROVIDER", DEFAULTS["CA_PROVIDER"]).strip().lower(),
            model=env.get("CA_MODEL", DEFAULTS["CA_MODEL"]).strip(),
            api_url=env.get("CA_API_URL", DEFAULTS["CA_API_URL"]).strip(),
            api_key=env.get("CA_API_KEY", DEFAULTS["CA_API_KEY"]).strip(),
            max_calls=_integer(env, "CA_MAX_CALLS", 1, 100),
            timeout_seconds=_integer(env, "CA_TIMEOUT_SECONDS", 1, 600),
            max_output_tokens=_integer(env, "CA_MAX_OUTPUT_TOKENS", 1, 100_000),
        )


class _Opener(Protocol):
    def open(self, request: urllib.request.Request, timeout: float | None = None) -> Any: ...


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def _validate_url(url: str) -> None:
    parts = urlsplit(url)
    if (
        len(url) > MAX_URL_CHARS
        or parts.scheme != "https"
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or parts.fragment
        or any(ord(c) < 33 for c in url)
    ):
        raise ProviderError("CA_API_URL must be an https URL without credentials")


class OpenAICompatibleProvider:
    """Hosted chat-completions client. HTTPS only, no redirects, bounded calls, bounded response size."""

    def __init__(self, config: ProviderConfig, opener: _Opener | None = None) -> None:
        self._config = config
        self._opener = opener or urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler)
        self._calls = 0
        self._lock = threading.Lock()

    @property
    def calls_made(self) -> int:
        return self._calls

    def complete(self, role: str, prompt: str) -> str:
        with self._lock:
            if self._calls >= self._config.max_calls:
                raise ProviderError("provider call budget exhausted")
            self._calls += 1
        name = re.sub(r"[^a-z_-]", "", role.lower())[:32] or "assistant"
        body = json.dumps({
            "model": self._config.model,
            "messages": [
                {"role": "system", "content": f"You are the {name} role in a coursework support pipeline. Reply in Markdown only."},
                {"role": "user", "content": prompt},
            ],
            "max_tokens": self._config.max_output_tokens,
            "stream": False,
        }).encode("utf-8")
        request = urllib.request.Request(
            self._config.api_url,
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self._config.api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        try:
            with self._opener.open(request, timeout=self._config.timeout_seconds) as response:
                raw = response.read(MAX_RESPONSE_BYTES + 1)
        except urllib.error.HTTPError as error:
            kind = "redirect (not followed)" if 300 <= error.code < 400 else "error"
            raise ProviderError(f"provider returned HTTP {error.code} {kind}") from None
        except (urllib.error.URLError, OSError, TimeoutError, ValueError) as error:
            raise ProviderError(f"provider request failed: {type(error).__name__}") from None
        if len(raw) > MAX_RESPONSE_BYTES:
            raise ProviderError("provider response was too large")
        try:
            choice = json.loads(raw)["choices"][0]
            content = choice["message"]["content"]
            finish = choice.get("finish_reason")
        except (ValueError, KeyError, IndexError, TypeError):
            raise ProviderError("provider returned an unexpected response") from None
        if not isinstance(content, str) or not content.strip():
            raise ProviderError("provider returned no text")
        if finish == "length":
            raise ProviderError("provider output hit the token limit; raise CA_MAX_OUTPUT_TOKENS")
        return content


def hosted_provider_from_environment(
    *,
    consent: bool,
    env: Mapping[str, str] | None = None,
    dotenv_path: Path | None = DEFAULT_DOTENV,
    opener: _Opener | None = None,
) -> OpenAICompatibleProvider:
    """Explicit hosted entry: loads the root .env (process environment wins), then applies the same fail-closed checks."""
    return hosted_provider_from_env(load_environment(env, dotenv_path), consent=consent, opener=opener)


def hosted_provider_from_env(env: Mapping[str, str], *, consent: bool, opener: _Opener | None = None) -> OpenAICompatibleProvider:
    """Fail closed: needs the provider enabled, complete configuration and explicit consent. Reads no files."""
    config = ProviderConfig.from_env(env)
    if config.provider != PROVIDER_NAME:
        raise ProviderError("hosted provider is disabled; set CA_PROVIDER=openai-compatible to enable it")
    if consent is not True:
        raise ProviderError("explicit consent to send the brief to the hosted provider is required")
    if not config.model or not config.api_key:
        raise ProviderError("CA_MODEL and CA_API_KEY must be set")
    _validate_url(config.api_url)
    if config.max_calls < REQUIRED_CALLS:
        raise ProviderError(f"CA_MAX_CALLS must be at least {REQUIRED_CALLS} for one full run")
    return OpenAICompatibleProvider(config, opener)

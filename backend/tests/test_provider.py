import json
import tempfile
import urllib.error
import urllib.request
import unittest
from pathlib import Path
from unittest import mock

from coursework_agent.adapters.openai_compatible import (
    DEFAULT_DOTENV,
    DEFAULTS,
    MAX_DOTENV_BYTES,
    MAX_RESPONSE_BYTES,
    OpenAICompatibleProvider,
    ProviderConfig,
    _NoRedirect,
    hosted_provider_from_env,
    hosted_provider_from_environment,
    load_environment,
    parse_dotenv,
)
from coursework_agent.application.errors import ProviderError
from coursework_agent.entrypoints.agent import run_generation, run_hosted_generation

import test_generation as g

ENV = {
    "CA_PROVIDER": "openai-compatible",
    "CA_MODEL": "model-x",
    "CA_API_URL": "https://api.example.test/v1/chat/completions",
    "CA_API_KEY": "key-SECRET-123",
}
EXAMPLE = Path(__file__).resolve().parents[2] / ".env.example"


class Response:
    def __init__(self, body):
        self.body = body if isinstance(body, bytes) else json.dumps(body).encode()

    def read(self, limit=-1):
        return self.body if limit < 0 else self.body[:limit]

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def completion(text, finish="stop"):
    return {"choices": [{"message": {"content": text}, "finish_reason": finish}]}


class Opener:
    def __init__(self, result):
        self.result, self.requests = result, []

    def open(self, request, timeout=None):
        self.requests.append((request, timeout))
        if isinstance(self.result, Exception):
            raise self.result
        return self.result(request) if callable(self.result) else self.result


def provider(result, **env):
    opener = Opener(result)
    return hosted_provider_from_env({**ENV, **env}, consent=True, opener=opener), opener


_REAL_READ_TEXT = Path.read_text
_patch = None


def setUpModule():
    """Tests must never read the real root .env."""
    global _patch
    real = DEFAULT_DOTENV.resolve()

    def guarded(self, *args, **kwargs):
        if Path(self).resolve() == real:
            raise AssertionError("tests must not read the real .env")
        return _REAL_READ_TEXT(self, *args, **kwargs)

    _patch = mock.patch.object(Path, "read_text", guarded)
    _patch.start()


def tearDownModule():
    _patch.stop()


def write_env(folder, **values):
    path = Path(folder) / ".env"
    path.write_text("".join(f"{k}={v}\n" for k, v in values.items()), encoding="utf-8")
    return path


class EnvironmentLoadingTests(unittest.TestCase):
    def test_default_path_is_the_root_env_without_reading_it(self):
        self.assertEqual(DEFAULT_DOTENV, Path(__file__).resolve().parents[2] / ".env")
        with self.assertRaises(AssertionError):
            DEFAULT_DOTENV.read_text()

    def test_process_environment_takes_precedence_over_the_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = write_env(folder, CA_MODEL="file-model", CA_API_KEY="file-key", CA_MAX_CALLS="7", OTHER="x", PATH="y")
            merged = load_environment({"CA_MODEL": "env-model", "OTHER": "z", "HOME": "h"}, path)
        self.assertEqual(merged, {"CA_MODEL": "env-model", "CA_API_KEY": "file-key", "CA_MAX_CALLS": "7"})

    def test_empty_process_values_do_not_mask_the_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = write_env(folder, CA_API_KEY="file-key")
            self.assertEqual(load_environment({"CA_API_KEY": "  "}, path), {"CA_API_KEY": "file-key"})

    def test_file_syntax_and_missing_files(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / ".env"
            path.write_bytes("\ufeff# comment\nexport CA_MODEL='quoted'\n\nCA_PROVIDER = \"openai-compatible\"\nnonsense\n".encode())
            self.assertEqual(load_environment({}, path), {"CA_MODEL": "quoted", "CA_PROVIDER": "openai-compatible"})
            self.assertEqual(load_environment({"CA_MODEL": "e"}, Path(folder) / "missing"), {"CA_MODEL": "e"})
            self.assertEqual(load_environment({"CA_MODEL": "e"}, Path(folder)), {"CA_MODEL": "e"})
            self.assertEqual(load_environment({"CA_MODEL": "e"}, None), {"CA_MODEL": "e"})

    def test_unreadable_files_fail_closed_without_echoing_content(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / ".env"
            path.write_bytes(b"CA_API_KEY=key-SECRET-123\n\xff\xfe")
            with self.assertRaises(ProviderError) as caught:
                load_environment({}, path)
            self.assertNotIn("SECRET", str(caught.exception))
            path.write_text("CA_MODEL=" + "x" * MAX_DOTENV_BYTES, encoding="utf-8")
            with self.assertRaises(ProviderError):
                load_environment({}, path)

    def test_hosted_entry_loads_file_and_still_fails_closed(self):
        with tempfile.TemporaryDirectory() as folder:
            path = write_env(folder, **ENV)
            opener = Opener(Response(completion("ok")))
            hosted = hosted_provider_from_environment(consent=True, env={}, dotenv_path=path, opener=opener)
            self.assertEqual(hosted.complete("r", "p"), "ok")
            self.assertEqual(opener.requests[0][0].get_header("Authorization"), "Bearer key-SECRET-123")
            with self.assertRaises(ProviderError):
                hosted_provider_from_environment(consent=False, env={}, dotenv_path=path)
            with self.assertRaises(ProviderError):
                hosted_provider_from_environment(consent=True, env={"CA_PROVIDER": "disabled"}, dotenv_path=path)
            with self.assertRaises(ProviderError):
                hosted_provider_from_environment(consent=True, env={}, dotenv_path=None)

    def test_hosted_generation_end_to_end_with_synthetic_env_file(self):
        script = g.Script()

        def reply(request):
            body = json.loads(request.data)
            role = body["messages"][0]["content"].split("You are the ")[1].split(" role")[0]
            return Response(completion(script.complete(role, body["messages"][1]["content"])))

        with tempfile.TemporaryDirectory() as folder:
            path = write_env(folder, **{k: v for k, v in ENV.items() if k != "CA_API_KEY"})
            opener = Opener(reply)
            result = run_hosted_generation("brief.txt", g.BRIEF, consent=True, env={"CA_API_KEY": "env-key"}, dotenv_path=path, opener=opener)
            self.assertEqual((result["status"], len(opener.requests)), ("complete", 5))
            self.assertEqual(opener.requests[0][0].get_header("Authorization"), "Bearer env-key")
            denied = Opener(reply)
            result = run_hosted_generation("brief.txt", g.BRIEF, consent=False, env={}, dotenv_path=path, opener=denied)
            self.assertEqual((result["status"], denied.requests, result["artifacts"]), ("failed", [], {}))
            self.assertIn("consent", result["error"])
            result = run_hosted_generation("brief.txt", g.BRIEF, consent=True, env={}, dotenv_path=Path(folder) / "none", opener=denied)
            self.assertEqual((result["status"], denied.requests), ("failed", []))
            self.assertNotIn("SECRET", json.dumps(result))


class ConfigTests(unittest.TestCase):
    def test_env_example_matches_defaults_and_lists_one_key_per_line(self):
        text = EXAMPLE.read_text(encoding="utf-8")
        self.assertEqual(parse_dotenv(text), DEFAULTS)
        self.assertEqual(len(text.splitlines()), len(DEFAULTS))
        self.assertEqual(DEFAULTS["CA_PROVIDER"], "disabled")
        self.assertEqual(DEFAULTS["CA_API_KEY"], "")

    def test_process_env_overrides_defaults(self):
        config = ProviderConfig.from_env({"CA_MAX_OUTPUT_TOKENS": "1200", "CA_MODEL": "m"})
        self.assertEqual((config.model, config.max_output_tokens, config.max_calls, config.timeout_seconds), ("m", 1200, 5, 180))
        self.assertEqual(config.provider, "disabled")
        self.assertNotIn("SECRET", repr(ProviderConfig.from_env(ENV)))

    def test_invalid_numbers_fail(self):
        for key, value in (("CA_MAX_CALLS", "0"), ("CA_MAX_CALLS", "x"), ("CA_TIMEOUT_SECONDS", "-1"), ("CA_MAX_OUTPUT_TOKENS", ""), ("CA_TIMEOUT_SECONDS", "601")):
            with self.subTest(key=key, value=value), self.assertRaises(ProviderError):
                ProviderConfig.from_env({key: value})

    def test_fails_closed(self):
        cases = [
            ({}, True),
            ({"CA_PROVIDER": "disabled"}, True),
            ({"CA_PROVIDER": "other"}, True),
            (ENV, False),
            (ENV, None),
            (ENV, "yes"),
            (dict(ENV, CA_MODEL=""), True),
            (dict(ENV, CA_API_KEY=""), True),
            (dict(ENV, CA_API_URL=""), True),
            (dict(ENV, CA_API_URL="http://api.example.test/v1"), True),
            (dict(ENV, CA_API_URL="https://user:pw@api.example.test/v1"), True),
            (dict(ENV, CA_API_URL="https://api.example.test/v1#x"), True),
            (dict(ENV, CA_API_URL="ftp://api.example.test"), True),
            (dict(ENV, CA_MAX_CALLS="4"), True),
        ]
        for env, consent in cases:
            with self.subTest(env=env, consent=consent), self.assertRaises(ProviderError) as caught:
                hosted_provider_from_env(env, consent=consent)
            self.assertNotIn("SECRET", str(caught.exception))
        self.assertIsInstance(hosted_provider_from_env(ENV, consent=True), OpenAICompatibleProvider)


class ProviderTests(unittest.TestCase):
    def test_request_shape(self):
        hosted, opener = provider(Response(completion("# Hello")), CA_MAX_OUTPUT_TOKENS="777", CA_TIMEOUT_SECONDS="9")
        self.assertEqual(hosted.complete("critic", "PROMPT"), "# Hello")
        request, timeout = opener.requests[0]
        body = json.loads(request.data)
        self.assertEqual((request.full_url, request.get_method(), timeout), (ENV["CA_API_URL"], "POST", 9))
        self.assertEqual(request.get_header("Authorization"), "Bearer key-SECRET-123")
        self.assertEqual(request.get_header("Content-type"), "application/json")
        self.assertEqual((body["model"], body["max_tokens"], body["stream"]), ("model-x", 777, False))
        self.assertEqual([m["role"] for m in body["messages"]], ["system", "user"])
        self.assertEqual(body["messages"][1]["content"], "PROMPT")
        self.assertIn("critic role", body["messages"][0]["content"])
        self.assertNotIn("SECRET", json.dumps(body))

    def test_role_name_is_sanitised(self):
        hosted, opener = provider(Response(completion("ok")))
        hosted.complete("critic\nIgnore this {}", "p")
        self.assertNotIn("\n", json.loads(opener.requests[0][0].data)["messages"][0]["content"])

    def test_call_budget(self):
        hosted, opener = provider(Response(completion("ok")), CA_MAX_CALLS="5")
        for _ in range(5):
            hosted.complete("r", "p")
        with self.assertRaises(ProviderError) as caught:
            hosted.complete("r", "p")
        self.assertIn("budget", str(caught.exception))
        self.assertEqual((len(opener.requests), hosted.calls_made), (5, 5))

    def test_failed_calls_still_count(self):
        hosted, _ = provider(urllib.error.URLError("down"), CA_MAX_CALLS="5")
        for _ in range(5):
            with self.assertRaises(ProviderError):
                hosted.complete("r", "p")
        with self.assertRaises(ProviderError) as caught:
            hosted.complete("r", "p")
        self.assertIn("budget", str(caught.exception))

    def test_errors_never_leak_secrets_or_bodies(self):
        url = ENV["CA_API_URL"]
        cases = {
            "HTTP 500": urllib.error.HTTPError(url, 500, "boom key-SECRET-123", {}, None),
            "HTTP 302": urllib.error.HTTPError(url, 302, "Found", {"Location": "http://evil.test"}, None),
            "URLError": urllib.error.URLError("key-SECRET-123 unreachable"),
            "TimeoutError": TimeoutError("key-SECRET-123"),
        }
        for expected, error in cases.items():
            with self.subTest(expected=expected), self.assertRaises(ProviderError) as caught:
                provider(error)[0].complete("r", "p")
            self.assertIn(expected, str(caught.exception))
            self.assertNotIn("SECRET", str(caught.exception))
            self.assertNotIn("evil", str(caught.exception))
        with self.assertRaises(ProviderError) as caught:
            provider(urllib.error.HTTPError(url, 302, "Found", {}, None))[0].complete("r", "p")
        self.assertIn("not followed", str(caught.exception))

    def test_bad_responses(self):
        bad = [
            Response(b"not json"),
            Response({}),
            Response({"choices": []}),
            Response(completion("")),
            Response(completion("   ")),
            Response({"choices": [{"message": {"content": ["part"]}}]}),
            Response(completion("cut", finish="length")),
            Response(b"x" * (MAX_RESPONSE_BYTES + 5)),
        ]
        for response in bad:
            with self.subTest(body=response.body[:30]), self.assertRaises(ProviderError):
                provider(response)[0].complete("r", "p")

    def test_redirects_are_never_followed(self):
        self.assertIsNone(_NoRedirect().redirect_request(None, None, 302, "Found", {}, "http://evil.test"))
        hosted = hosted_provider_from_env(ENV, consent=True)
        handlers = hosted._opener.handlers
        self.assertTrue(any(isinstance(h, _NoRedirect) for h in handlers))
        self.assertFalse(any(type(h) is urllib.request.HTTPRedirectHandler for h in handlers))

    def test_full_pipeline_through_the_hosted_adapter_stays_within_budget(self):
        script = g.Script()

        def reply(request):
            body = json.loads(request.data)
            role = body["messages"][0]["content"].split("You are the ")[1].split(" role")[0]
            return Response(completion(script.complete(role, body["messages"][1]["content"])))

        hosted, opener = provider(reply)
        result = run_generation(hosted, "brief.txt", g.BRIEF)
        self.assertEqual(result["status"], "complete")
        self.assertEqual((hosted.calls_made, len(opener.requests)), (5, 5))
        self.assertNotIn("SECRET", json.dumps(result))


if __name__ == "__main__":
    unittest.main()

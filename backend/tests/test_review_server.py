import json
import queue
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch

from test_generation import BRIEF, run, Script

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[1]), *sys.path]):
    import review_server
    import review_cli


class TestBrowserReview(unittest.TestCase):
    def test_local_post_requires_same_origin_confirmation_and_valid_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source, saved = root / "brief.txt", root / "results.json"
            source.write_bytes(BRIEF)
            old = run()[1]
            saved.write_text(json.dumps(old))
            (root / "assets").mkdir()
            (root / "index.html").write_text('"/assets/app.js" "/assets/app.css"')
            (root / "assets/app.js").write_text("// embedded-run")
            (root / "assets/app.css").write_text("")
            provider = Script()
            events = queue.Queue()
            thread = threading.Thread(target=review_server.serve,
                args=(source, saved, root, lambda: provider, "test provider"),
                kwargs={"ready": lambda server, url: events.put((server, url))}, daemon=True)
            thread.start()
            server, url = events.get(timeout=5)
            try:
                origin = url.rsplit("/", 1)[0]
                opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                with opener.open(url, timeout=5) as response:
                    page = response.read()
                    self.assertIn(b"embedded-run", page)
                    self.assertIn(b"brief.txt", page)
                    self.assertIn(b"Synthetic Brief Alpha", page)
                    self.assertNotIn(b"promptSha256", page)
                self.assertFalse(provider.roles)
                data = json.dumps({"version": 1, "runId": old["trace"]["runId"],
                                   "responses": [{"id":"criterion-C2", "answer":"Evidence"}]}).encode()
                headers = {"Content-Type": "application/json", "Origin": origin, "X-Review-Action": "reassess"}
                for mod in ({"Origin":"https://invalid.example"}, {"X-Review-Action":""}):
                    with self.assertRaises(urllib.error.HTTPError) as err:
                        opener.open(urllib.request.Request(url, data, headers | mod), timeout=5)
                    self.assertEqual(err.exception.code, 403)
                self.assertFalse(provider.roles)
                with opener.open(urllib.request.Request(url, data, headers), timeout=5) as response:
                    result = json.load(response)
                self.assertEqual(provider.roles, ["critic", "reviser", "grader"])
                self.assertEqual(result["status"], "complete")
                self.assertEqual(len(list(root.glob("review-*.json"))), 1)
                self.assertEqual(json.loads(saved.read_bytes()), old)
            finally:
                server.shutdown()
                thread.join(timeout=5)

    @patch.object(review_cli.shutil, "which", return_value="codex")
    @patch.object(review_cli.subprocess, "run")
    def test_cli_sends_only_prompt_via_stdin(self, invoke, _which):
        def reply(args, **kwargs):
            self.assertIn("read-only", args)
            self.assertIn("--ephemeral", args)
            self.assertNotIn("private reply", str(args))
            self.assertIn(b"private reply", kwargs["input"])
            Path(args[-2]).write_text("done")
            return review_cli.subprocess.CompletedProcess(args, 0)
        invoke.side_effect = reply
        cli = review_cli.ReviewCLI()
        for role in ("critic", "reviser", "grader"):
            self.assertEqual(cli.complete(role, "private reply"), "done")
        with self.assertRaises(review_cli.ProviderError):
            cli.complete("grader", "extra")
        self.assertEqual(invoke.call_count, 3)

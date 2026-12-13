import copy
import json
import unittest

from coursework_agent.application.replies import prepare_revision
from coursework_agent.domain.errors import ValidationError
from coursework_agent.entrypoints.agent import run_generation
from test_generation import BRIEF, REVISER, Script, run


class ReplyTests(unittest.TestCase):
    def setUp(self):
        _, self.old = run(Script(reviser=REVISER.replace("REVISED-MARKER", "[TO BE COMPLETED BY STUDENT: add proof]")))
        self.packet = {"version": 1, "runId": self.old["trace"]["runId"], "responses": [
            {"id": "criterion-C2", "answer": "see project diary", "prompt": "forged"},
            {"id": "D1-0", "answer": "evidence from minutes"},
        ]}

    def test_revision_only_calls_review_roles(self):
        provider = Script()
        revision = prepare_revision(self.old, self.packet, BRIEF)
        result = run_generation(provider, "brief.txt", BRIEF, revision=revision)
        self.assertEqual(result["status"], "complete")
        self.assertEqual(provider.roles, ["critic", "reviser", "grader"])
        self.assertEqual(result["trace"]["parentRunId"], self.packet["runId"])
        self.assertNotEqual(result["trace"]["runId"], self.packet["runId"])
        for prompt in provider.prompts.values():
            self.assertIn("see project diary", prompt)
            self.assertIn("add proof", prompt)
            self.assertIn("evidence from minutes", prompt)
            self.assertNotIn("forged", prompt)
        self.assertNotIn("project diary", json.dumps(result["trace"]))
        self.assertEqual(result["artifacts"]["assessment"]["verdicts"][1]["verdict"], "Partly met")
        self.assertIn("add proof", self.old["artifacts"]["deliverables"][0]["markdown"])

    def test_rejects_stale_or_untrusted_replies(self):
        for patch in ({"runId": "stale"}, {"responses": []}, {"responses": self.packet["responses"]*2},
                      {"responses": [{"id": "D3-0", "answer": "invalid"}]},
                      {"responses": [{"id": "criterion-C2", "answer": " "}]}):
            with self.assertRaises(ValidationError):
                prepare_revision(self.old, self.packet | patch, BRIEF)
        with self.assertRaises(ValidationError):
            prepare_revision(self.old, self.packet, BRIEF + b"!")
        changed = copy.deepcopy(self.old)
        changed["artifacts"]["deliverables"][0]["markdown"] += "tamper"
        with self.assertRaises(ValidationError):
            prepare_revision(changed, self.packet, BRIEF)

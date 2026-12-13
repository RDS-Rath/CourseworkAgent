import threading
import time
import unittest

from coursework_agent.application.review import ReviewOrchestrator
from coursework_agent.domain.review import (
    MAX_ITEMS,
    MAX_TEXT,
    AssessmentAnalyst,
    EvidenceGrader,
    RequirementsPlanner,
    ReviewRequest,
    role_result,
)


def request(findings, **overrides):
    values = dict(
        title="Sorting", module="COM2048", university="Example University",
        findings=tuple(findings), line_count=10, truncated=False,
    )
    return ReviewRequest(**{**values, **overrides})


def f(kind, line, text):
    return {"kind": kind, "line": line, "text": text}


FULL = [
    f("deadline", 2, "Due 15 January 2027 at 16:00 GMT."),
    f("deliverable", 4, "Submit a report."),
    f("constraint", 5, "You must cite sources."),
    f("assessment", 8, "Correctness 40%, experiments 30%, discussion 30%."),
]


class Recorder:
    def __init__(self, role, title, result=None, error=None, delay=0.0):
        self.role, self.title, self.result, self.error, self.delay = role, title, result, error, delay
        self.requests, self.thread = [], None

    def run(self, req, *args):
        self.requests.append((req, args))
        self.thread = threading.current_thread()
        time.sleep(self.delay)
        if self.error:
            raise self.error
        return self.result or role_result(self.role, self.title, "ok")


class WorkerTests(unittest.TestCase):
    def test_requirements_worker_uses_context_and_lines(self):
        result = RequirementsPlanner().run(request(FULL))
        self.assertIn('"Sorting" · COM2048 · Example University', result["summary"])
        self.assertEqual([(i["label"], i["line"]) for i in result["items"]],
                         [("Deadline", 2), ("Deliverable", 4), ("Constraint", 5)])
        self.assertEqual(result["missing"], [])
        self.assertIn("Plan a task for the deliverable on line 4.", result["nextSteps"])

    def test_requirements_missing_dates_and_deliverables(self):
        result = RequirementsPlanner().run(request([f("constraint", 1, "You must test.")], university=""))
        self.assertEqual(result["missing"], ["No submission date found.", "No deliverables found."])
        self.assertNotIn("Example University", result["summary"])
        timezone = RequirementsPlanner().run(request([f("deadline", 3, "Due 2027-01-15 at 16:00")]))
        self.assertEqual(timezone["missing"], ["Deadline timezone not stated.", "No deliverables found."])

    def test_assessment_totals_and_missing_rubric(self):
        self.assertEqual(AssessmentAnalyst().run(request(FULL))["missing"], [])
        partial = AssessmentAnalyst().run(request([f("assessment", 3, "Report 40%, code 30%")]))
        self.assertEqual(partial["missing"], ["Percentages found add up to 70%, not 100%."])
        none = AssessmentAnalyst().run(request([]))
        self.assertEqual(none["missing"], ["No rubric weights or marks found."])
        self.assertEqual(none["items"], [])

    def test_marks_without_percentages_do_not_invent_totals(self):
        result = AssessmentAnalyst().run(request([f("assessment", 3, "Worth 20 marks")]))
        self.assertEqual(result["missing"], [])

    def test_grader_is_ungraded_with_no_score(self):
        result = EvidenceGrader().run(request(FULL), [])
        self.assertEqual(result["grade"], {"status": "ungraded", "reason": "No submission provided", "score": None})
        self.assertTrue(result["summary"].startswith("Ungraded: no submission was provided"))
        self.assertEqual([i["line"] for i in result["items"]], [2, 4, 8])
        self.assertEqual(result["missing"], [])

    def test_grader_reports_gaps_and_bad_citations(self):
        bad = role_result("x", "Worker X", "s", [{"label": "L", "line": 99, "text": "t"}])
        failed = role_result("y", "Worker Y", "s", status="failed")
        result = EvidenceGrader().run(request([], truncated=True), [bad, failed])
        self.assertEqual(result["missing"], [
            "No deadline evidence found.",
            "No deliverable evidence found.",
            "No rubric evidence found.",
            "Worker X cites line 99, which is outside the brief.",
            "Worker Y did not complete, so its results were not checked.",
            "Some lines or matches were shortened or omitted, so evidence may be incomplete.",
        ])
        self.assertEqual(result["grade"]["status"], "ungraded")

    def test_results_are_bounded(self):
        many = [f("constraint", i + 1, "must " + "x" * 1000) for i in range(100)]
        result = RequirementsPlanner().run(request(many, line_count=200))
        self.assertEqual(len(result["items"]), MAX_ITEMS)
        self.assertTrue(all(len(i["text"]) <= MAX_TEXT for i in result["items"]))


class OrchestratorTests(unittest.TestCase):
    def test_default_review_shape_and_order(self):
        review = ReviewOrchestrator().review(request(FULL))
        self.assertEqual(review["mode"], "rule-based")
        self.assertIn("nothing is scored", review["label"])
        self.assertEqual(review["context"], {"title": "Sorting", "module": "COM2048", "university": "Example University"})
        self.assertEqual([r["role"] for r in review["roles"]], ["requirements", "assessment"])
        self.assertEqual(review["grader"]["role"], "grader")
        self.assertTrue(all(r["status"] == "ok" for r in review["roles"]))

    def test_context_and_findings_reach_every_role(self):
        a, b = Recorder("a", "A"), Recorder("b", "B")
        grader = Recorder("g", "G", role_result("g", "G", "graded"))
        req = request(FULL)
        review = ReviewOrchestrator([a, b], grader).review(req)
        self.assertIs(a.requests[0][0], req)
        self.assertIs(b.requests[0][0], req)
        self.assertIs(grader.requests[0][0], req)
        self.assertEqual(req.university, "Example University")
        self.assertEqual([r["role"] for r in grader.requests[0][1][0]], ["a", "b"])
        self.assertEqual(review["grader"]["summary"], "graded")

    def test_workers_run_in_parallel_and_independently(self):
        a, b = Recorder("a", "A", delay=0.3), Recorder("b", "B", delay=0.3)
        started = time.monotonic()
        review = ReviewOrchestrator([a, b]).review(request(FULL))
        self.assertLess(time.monotonic() - started, 0.55)
        self.assertIsNot(a.thread, b.thread)
        self.assertNotEqual(a.thread, threading.current_thread())
        self.assertEqual([r["status"] for r in review["roles"]], ["ok", "ok"])

    def test_worker_failure_is_isolated_and_reported_to_grader(self):
        broken = Recorder("a", "Broken worker", error=RuntimeError("secret brief text"))
        fine = Recorder("b", "B")
        review = ReviewOrchestrator([broken, fine]).review(request(FULL))
        self.assertEqual([r["status"] for r in review["roles"]], ["failed", "ok"])
        self.assertNotIn("secret", str(review))
        self.assertIn("Broken worker did not complete, so its results were not checked.", review["grader"]["missing"])
        self.assertEqual(review["grader"]["grade"]["status"], "ungraded")

    def test_slow_worker_times_out(self):
        slow = Recorder("a", "Slow", delay=0.5)
        review = ReviewOrchestrator([slow, Recorder("b", "B")], timeout=0.05).review(request(FULL))
        self.assertEqual([r["status"] for r in review["roles"]], ["failed", "ok"])

    def test_malformed_worker_output_is_rejected(self):
        for bad in ("text", {"status": "ok"}, {"status": "weird"}):
            review = ReviewOrchestrator([Recorder("a", "A", result=bad)]).review(request(FULL))
            self.assertEqual(review["roles"][0]["status"], "failed")

    def test_oversized_replacement_output_is_bounded(self):
        raw = role_result("a", "A", "s")
        raw["items"] = [{"label": "x", "line": "7", "text": "y" * 5000}] * 100
        raw["missing"] = ["m" * 5000] * 100
        review = ReviewOrchestrator([Recorder("a", "A", result=raw)]).review(request(FULL))
        role = review["roles"][0]
        self.assertEqual(len(role["items"]), MAX_ITEMS)
        self.assertIsNone(role["items"][0]["line"])
        self.assertTrue(all(len(i["text"]) <= MAX_TEXT for i in role["items"]))
        self.assertLessEqual(len(role["missing"]), 10)

    def test_grader_failure_is_reported(self):
        grader = Recorder("g", "G", error=ValueError("boom"))
        review = ReviewOrchestrator([Recorder("a", "A")], grader).review(request(FULL))
        self.assertEqual(review["grader"]["status"], "failed")
        self.assertNotIn("grade", review["grader"])


if __name__ == "__main__":
    unittest.main()

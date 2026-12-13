import hashlib
import unittest

from coursework_agent.domain.brief import MAX_BRIEF_BYTES, MAX_FINDINGS, MAX_QUOTE_CHARS, extract_brief
from coursework_agent.domain.errors import ValidationError


def pairs(result):
    return [(f["kind"], f["line"]) for f in result["findings"]]


class ExtractBriefTests(unittest.TestCase):
    def test_hash_and_shape(self):
        data = b"Plain prose about sorting.\n"
        result = extract_brief("brief.txt", data)
        self.assertEqual(result["sha256"], hashlib.sha256(data).hexdigest())
        self.assertEqual(result["lineCount"], 1)
        self.assertEqual(result["findings"], [])
        self.assertIs(result["truncated"], False)

    def test_each_kind_detected(self):
        text = (
            "Due: 2026-03-12 at 14:00\n"
            "Deliverables\n"
            "You must not use built-in sorting\n"
            "Benchmark is worth 30%\n"
        )
        result = extract_brief("brief.md", text.encode())
        self.assertEqual(
            pairs(result),
            [("deadline", 1), ("deliverable", 2), ("constraint", 3), ("assessment", 4)],
        )

    def test_multiple_kinds_on_one_line(self):
        line = "Submit your report by Friday, maximum 1,200 words (40 marks)"
        result = extract_brief("b.txt", line.encode())
        self.assertEqual(
            pairs(result),
            [("deadline", 1), ("deliverable", 1), ("constraint", 1), ("assessment", 1)],
        )

    def test_crlf_blank_lines_and_exact_text(self):
        text = "Intro\r\n\r\n   You must cite sources.  \r\n\r\nWorth 20 marks\r\n"
        result = extract_brief("b.txt", text.encode())
        self.assertEqual(result["lineCount"], 5)
        self.assertEqual(
            result["findings"],
            [
                {"kind": "constraint", "line": 3, "text": "   You must cite sources.  "},
                {"kind": "assessment", "line": 5, "text": "Worth 20 marks"},
            ],
        )

    def test_lone_cr_and_mixed_endings(self):
        result = extract_brief("b.txt", b"a\rYou must stop\nb\r\nWeighting 10%")
        self.assertEqual(result["lineCount"], 4)
        self.assertEqual(pairs(result), [("constraint", 2), ("assessment", 4)])

    def test_unicode_line_separators_do_not_split(self):
        result = extract_brief("b.txt", "one\u2028two must\n".encode())
        self.assertEqual(result["lineCount"], 1)

    def test_bom_stripped_and_extension_case_insensitive(self):
        result = extract_brief("BRIEF.MD", b"\xef\xbb\xbfYou must test")
        self.assertEqual(result["findings"][0]["text"], "You must test")

    def test_no_false_positive_without_date_or_object(self):
        text = "Please submit early.\nThe deadline is approaching.\nWe provide support.\n"
        self.assertEqual(extract_brief("b.txt", text.encode())["findings"], [])

    def test_quote_truncated_and_flagged(self):
        line = "You must " + "x" * 600
        result = extract_brief("b.txt", line.encode())
        self.assertEqual(len(result["findings"][0]["text"]), MAX_QUOTE_CHARS)
        self.assertTrue(line.startswith(result["findings"][0]["text"]))
        self.assertIs(result["truncated"], True)

    def test_findings_bounded_and_flagged(self):
        text = "\n".join(f"Rule {i}: you must comply" for i in range(MAX_FINDINGS + 5))
        result = extract_brief("b.txt", text.encode())
        self.assertEqual(len(result["findings"]), MAX_FINDINGS)
        self.assertEqual(result["lineCount"], MAX_FINDINGS + 5)
        self.assertIs(result["truncated"], True)

    def test_exactly_max_findings_not_truncated(self):
        text = "\n".join("you must comply" for _ in range(MAX_FINDINGS))
        result = extract_brief("b.txt", text.encode())
        self.assertEqual(len(result["findings"]), MAX_FINDINGS)
        self.assertIs(result["truncated"], False)

    def test_size_limit_boundary(self):
        ok = b"a" * (MAX_BRIEF_BYTES - 1) + b"\n"
        self.assertEqual(extract_brief("b.txt", ok)["lineCount"], 1)
        with self.assertRaises(ValidationError):
            extract_brief("b.txt", ok + b"a")

    def test_rejections(self):
        cases = [
            ("b.pdf", b"You must"),
            ("b", b"You must"),
            ("b.txt", b"abc\x00def"),
            ("b.txt", b"abc\x1bdef"),
            ("b.txt", b"abc\x0bdef"),
            ("b.txt", b"\xff\xfe\xfa"),
            ("b.txt", b""),
            ("b.md", b" \r\n\t\n"),
        ]
        for filename, data in cases:
            with self.subTest(filename=filename, data=data):
                with self.assertRaises(ValidationError):
                    extract_brief(filename, data)


class GuidanceDetectionTests(unittest.TestCase):
    def kinds(self, text, name="b.txt"):
        return [f["kind"] for f in extract_brief(name, text.encode())["findings"]]

    def test_need_to_with_deliverables_in_html(self):
        html = "<p>You need to introduce the dataset in both the presentation and the essay.</p>"
        self.assertEqual(self.kinds(html, "b.html"), ["deliverable", "constraint"])

    def test_leading_ensure_is_a_constraint(self):
        for text in (
            "Ensure all figures are labelled.",
            "- Ensure all figures are labelled.",
            "  1. Please ensure all figures are labelled.",
        ):
            with self.subTest(text=text):
                self.assertEqual(self.kinds(text), ["constraint"])
        self.assertEqual(self.kinds("<li>Ensure tests pass</li>", "b.html"), ["constraint"])

    def test_other_mandatory_phrasing(self):
        for text in ("Students have to cite sources.", "Each team is required to log changes.", "It needs to compile."):
            with self.subTest(text=text):
                self.assertEqual(self.kinds(text), ["constraint"])

    def test_suggestions_are_not_constraints(self):
        for text in (
            "You should introduce the dataset in the presentation.",
            "You could include a poster and an essay.",
            "You can submit early.",
            "A suggested template is available for the report.",
            "We suggest that you ensure tests pass.",
            "You don't need to include an appendix.",
            "You do not need to submit slides.",
            "There is no need to write a report.",
            "Students are not required to attend.",
            "You do not have to use the template for the essay.",
        ):
            with self.subTest(text=text):
                self.assertEqual([k for k in self.kinds(text) if k == "constraint"], [])

    def test_suggestions_do_not_become_deliverables(self):
        self.assertEqual(self.kinds("You should write a report and an essay."), [])
        self.assertEqual(self.kinds("You must not copy the existing code."), ["constraint"])


class ExtractHtmlBriefTests(unittest.TestCase):
    def test_blocks_lines_entities_and_inline_tags(self):
        html = (
            "<!doctype html>\r\n<html>\r\n<head><title>You must ignore this</title>\r\n"
            "<style>p { content: 'You must not' }</style></head>\r\n<body>\r\n"
            "<script>var s = 'Due: 2026-03-12 and you must';</script>\r\n\r\n"
            "<h1>Deliverables</h1>\r\n"
            "<p>You <b>must</b>\r\n   not use &lt;sort&gt; &amp; <i>friends</i>.</p>\r\n"
            "<template><p>You must hidden</p></template>\r\n"
            "<!-- You must in a comment -->\r\n"
            "<p>Worth&nbsp;30&#37;</p></body></html>"
        )
        result = extract_brief("Brief.HTML", html.encode())
        self.assertEqual(result["lineCount"], 13)
        self.assertEqual(
            result["findings"],
            [
                {"kind": "deliverable", "line": 8, "text": "Deliverables"},
                {"kind": "constraint", "line": 9, "text": "You must not use <sort> & friends."},
                {"kind": "assessment", "line": 13, "text": "Worth 30%"},
            ],
        )

    def test_table_cells_and_list_items_are_separate(self):
        html = (
            "<table><tr><td>Report</td><td>40 marks</td></tr>\n"
            "<tr><td>You must cite</td><td>Due 2026-03-12</td></tr></table>\n"
            "<ul><li>Submit a zip file</li><li>Max 1,200 words</li></ul>"
        )
        result = extract_brief("b.htm", html.encode())
        self.assertEqual(
            [(f["kind"], f["line"], f["text"]) for f in result["findings"]],
            [
                ("assessment", 1, "40 marks"),
                ("constraint", 2, "You must cite"),
                ("deadline", 2, "Due 2026-03-12"),
                ("deliverable", 3, "Submit a zip file"),
                ("constraint", 3, "Max 1,200 words"),
            ],
        )

    def test_unclosed_head_and_malformed_markup(self):
        html = "<html><head><title>x</title>\n<body>\n<p>You must stop<div>Weighting 10%"
        result = extract_brief("b.html", html.encode())
        self.assertEqual(pairs(result), [("constraint", 3), ("assessment", 3)])

    def test_hash_is_over_raw_bytes_and_bom_allowed(self):
        data = b"\xef\xbb\xbf<p>You must test</p>"
        result = extract_brief("b.html", data)
        self.assertEqual(result["sha256"], hashlib.sha256(data).hexdigest())
        self.assertEqual(result["findings"][0]["text"], "You must test")

    def test_bounds(self):
        many = "".join(f"<li>you must {i}</li>\n" for i in range(MAX_FINDINGS + 3))
        result = extract_brief("b.html", many.encode())
        self.assertEqual(len(result["findings"]), MAX_FINDINGS)
        self.assertIs(result["truncated"], True)
        long = extract_brief("b.html", ("<p>You must " + "x" * 600 + "</p>").encode())
        self.assertEqual(len(long["findings"][0]["text"]), MAX_QUOTE_CHARS)
        self.assertIs(long["truncated"], True)

    def test_html_rejections(self):
        cases = [
            b"<script>You must</script><style>a{}</style>",
            b"<head><title>You must</title></head>",
            b"<p>abc\x00</p>",
            b"<p>\xff\xfe</p>",
            b"   ",
        ]
        for data in cases:
            with self.subTest(data=data):
                with self.assertRaises(ValidationError):
                    extract_brief("b.html", data)


if __name__ == "__main__":
    unittest.main()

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


if __name__ == "__main__":
    unittest.main()

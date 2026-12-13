import dataclasses
import hashlib
import unittest

from coursework_agent.adapters.memory import InMemoryKnowledgeStore
from coursework_agent.application.errors import ConflictError, NotFoundError, UnauthorizedError
from coursework_agent.application.grants import MAX_TTL_SECONDS, GrantSigner
from coursework_agent.application.knowledge import KnowledgeService
from coursework_agent.domain import knowledge
from coursework_agent.domain.errors import ValidationError

A1 = "11111111-1111-4111-8111-111111111111"
A2 = "22222222-2222-4222-8222-222222222222"
SECRET = b"s" * 32
HTML = (
    b"<html><head><title>zebra secret</title></head><body>\r\n"
    b"<h1>Marmalade project</h1>\r\n"
    b"<p>Build a marmalade <b>classifier</b> and report on oranges.</p>\r\n"
    b"<table><tr><td>Citrus rubric</td><td>40%</td></tr></table>\r\n"
    b"<script>zebra()</script></body></html>"
)
PLAIN = b"apple apple apple\nbanana\n\napple banana\n"


class Clock:
    def __init__(self, now=1_000_000):
        self.now = now

    def __call__(self):
        return self.now


class Fixture(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.signer = GrantSigner(SECRET, self.clock)
        self.store = InMemoryKnowledgeStore()
        self.service = KnowledgeService(self.store, self.signer)

    def grant(self, owner="alice", assignment=A1, run="run1", tools=("knowledge.search", "knowledge.open"), ttl=60):
        return self.signer.issue(owner, assignment, run, tools, ttl)

    def ingest(self, content=HTML, name="brief.html", owner="alice", assignment=A1, run="run1"):
        return self.service.ingest(owner, assignment, run, name, content)


class IndexTests(Fixture):
    def test_all_visible_html_segments_are_indexed_with_source_lines(self):
        summary = self.ingest()
        self.assertEqual(summary["sourceSha256"], hashlib.sha256(HTML).hexdigest())
        self.assertEqual(summary["chunkCount"], 4)
        token = self.grant()
        self.assertEqual(self.service.search(token, "zebra secret")["hits"], [])
        hits = self.service.search(token, "marmalade")["hits"]
        self.assertEqual([h["line"] for h in hits], [2, 3])
        self.assertEqual(hits[0]["id"], f"{summary['sourceSha256']}#L2.0")
        cells = self.service.search(token, "40")["hits"]
        self.assertEqual((cells[0]["line"], cells[0]["text"], cells[0]["id"][-5:]), (4, "40%", "#L4.1"))
        self.assertEqual(self.service.search(token, "rubric")["hits"][0]["id"][-5:], "#L4.0")

    def test_plain_text_bm25_ranking_and_ties(self):
        self.ingest(PLAIN, "b.txt")
        token = self.grant()
        banana = self.service.search(token, "banana")["hits"]
        self.assertEqual([h["line"] for h in banana], [2, 4])
        self.assertGreater(banana[0]["score"], banana[1]["score"])
        apple = self.service.search(token, "apple")["hits"]
        self.assertEqual([h["line"] for h in apple], [1, 4])
        both = self.service.search(token, "APPLE banana")["hits"]
        self.assertEqual(both[0]["line"], 4)
        self.assertEqual(len(self.service.search(token, "apple banana", 1)["hits"]), 1)

    def test_rare_terms_outrank_common_terms(self):
        self.ingest(b"common common\ncommon rare\ncommon\ncommon\n", "b.txt")
        hits = self.service.search(self.grant(), "common rare")["hits"]
        self.assertEqual(hits[0]["line"], 2)

    def test_long_lines_are_split_into_bounded_linked_chunks(self):
        self.ingest(("word " * 1000).encode(), "b.md")
        token = self.grant()
        first = self.service.search(token, "word", 20)["hits"]
        self.assertTrue(first)
        index = self.store.get(("alice", A1, "run1"))
        self.assertGreater(len(index.chunks), 3)
        self.assertTrue(all(len(c.text) <= knowledge.MAX_CHUNK_CHARS for c in index.chunks))
        self.assertEqual({c.line for c in index.chunks}, {1})
        opened = self.service.open_chunk(token, index.chunks[1].id)
        self.assertEqual((opened["previous"], opened["next"]), (index.chunks[0].id, index.chunks[2].id))
        self.assertIsNone(self.service.open_chunk(token, index.chunks[0].id)["previous"])
        self.assertIsNone(self.service.open_chunk(token, index.chunks[-1].id)["next"])

    def test_chunk_count_is_bounded(self):
        summary = self.ingest(b"w\n" * (knowledge.MAX_CHUNKS + 100), "b.txt")
        self.assertEqual(summary["chunkCount"], knowledge.MAX_CHUNKS)
        self.assertTrue(summary["truncated"])
        self.assertTrue(self.service.search(self.grant(), "w", 20)["truncated"])

    def test_index_is_immutable(self):
        self.ingest()
        index = self.store.get(("alice", A1, "run1"))
        with self.assertRaises(dataclasses.FrozenInstanceError):
            index.sha256 = "x"
        with self.assertRaises(TypeError):
            index.doc_freq["marmalade"] = 99
        with self.assertRaises(TypeError):
            index.term_freqs[0]["new"] = 1
        with self.assertRaises(ConflictError):
            self.ingest(b"different brief", "b.txt")
        self.assertIs(self.store.get(("alice", A1, "run1")), index)
        self.assertEqual(self.service.search(self.grant(), "different")["hits"], [])

    def test_ingest_rejects_bad_input(self):
        for content, name in ((b"  \n", "b.txt"), (b"<script>x</script>", "b.html"), (b"a\x00b", "b.txt"), (b"x", "b.pdf")):
            with self.subTest(content=content), self.assertRaises(ValidationError):
                self.ingest(content, name)
        for owner, assignment, run in (("", A1, "r"), ("a", "nope", "r"), ("a", A1, "bad run"), ("a", A1, "x" * 65)):
            with self.subTest(owner=owner, assignment=assignment, run=run), self.assertRaises(ValidationError):
                self.service.ingest(owner, assignment, run, "b.txt", b"text")


class IsolationTests(Fixture):
    def test_scopes_are_isolated(self):
        self.ingest(b"alice private brief about kiwis", "b.txt")
        self.ingest(b"bob brief about plums", "b.txt", owner="bob")
        self.ingest(b"second assignment about figs", "b.txt", assignment=A2)
        self.ingest(b"second run about dates", "b.txt", run="run2")
        alice = self.grant()
        self.assertEqual(len(self.service.search(alice, "kiwis")["hits"]), 1)
        for other in (self.grant("bob"), self.grant(assignment=A2), self.grant(run="run2")):
            self.assertEqual(self.service.search(other, "kiwis")["hits"], [])
        alice_id = self.service.search(alice, "kiwis")["hits"][0]["id"]
        for other in (self.grant("bob"), self.grant(assignment=A2), self.grant(run="run2")):
            with self.assertRaises(NotFoundError):
                self.service.open_chunk(other, alice_id)

    def test_same_content_shares_ids_but_not_indexes(self):
        self.ingest(b"identical", "b.txt")
        self.ingest(b"identical", "b.txt", owner="bob")
        alice_id = self.service.search(self.grant(), "identical")["hits"][0]["id"]
        self.assertEqual(self.service.open_chunk(self.grant("bob"), alice_id)["text"], "identical")
        self.assertIsNot(self.store.get(("alice", A1, "run1")), self.store.get(("bob", A1, "run1")))

    def test_unindexed_scope_is_not_found(self):
        self.ingest()
        with self.assertRaises(NotFoundError):
            self.service.search(self.grant(run="other"), "marmalade")


class GrantTests(Fixture):
    def test_expiry(self):
        self.ingest()
        token = self.grant(ttl=30)
        self.clock.now += 29
        self.assertTrue(self.service.search(token, "marmalade")["hits"])
        self.clock.now += 1
        with self.assertRaises(UnauthorizedError):
            self.service.search(token, "marmalade")
        with self.assertRaises(UnauthorizedError):
            self.service.granted_tools(token)

    def test_tool_scope(self):
        self.ingest()
        search_only = self.grant(tools=["knowledge.search"])
        hit = self.service.search(search_only, "marmalade")["hits"][0]["id"]
        with self.assertRaises(UnauthorizedError):
            self.service.open_chunk(search_only, hit)
        open_only = self.grant(tools=["knowledge.open"])
        with self.assertRaises(UnauthorizedError):
            self.service.search(open_only, "marmalade")
        self.assertEqual(self.service.open_chunk(open_only, hit)["line"], 2)

    def test_forged_and_malformed_tokens(self):
        self.ingest()
        good = self.grant()
        payload, _, signature = good.partition(".")
        other = GrantSigner(b"t" * 32, self.clock).issue("alice", A1, "run1", ["knowledge.search"], 60)
        tampered_signature = signature[:-2] + ("AA" if not signature.endswith("AA") else "BB")
        bad = [None, 5, "", ".", "a.b", good + "x", payload, other, payload + "." + tampered_signature, "é" * 10, "A" * 5000]
        for token in bad:
            with self.subTest(token=str(token)[:20]), self.assertRaises(UnauthorizedError):
                self.service.search(token, "marmalade")

    def test_issue_validation(self):
        for kwargs in (
            dict(owner="", assignment_id=A1, run_id="r", tools=["knowledge.search"], ttl_seconds=5),
            dict(owner="a", assignment_id="x", run_id="r", tools=["knowledge.search"], ttl_seconds=5),
            dict(owner="a", assignment_id=A1, run_id="r/x", tools=["knowledge.search"], ttl_seconds=5),
            dict(owner="a", assignment_id=A1, run_id="r", tools=[], ttl_seconds=5),
            dict(owner="a", assignment_id=A1, run_id="r", tools=["shell.exec"], ttl_seconds=5),
            dict(owner="a", assignment_id=A1, run_id="r", tools=["knowledge.search"], ttl_seconds=0),
            dict(owner="a", assignment_id=A1, run_id="r", tools=["knowledge.search"], ttl_seconds=MAX_TTL_SECONDS + 1),
            dict(owner="a", assignment_id=A1, run_id="r", tools=["knowledge.search"], ttl_seconds=True),
        ):
            with self.subTest(**kwargs), self.assertRaises(ValidationError):
                self.signer.issue(**kwargs)
        with self.assertRaises(ValueError):
            GrantSigner(b"short")


class ValidationTests(Fixture):
    def test_malformed_arguments(self):
        self.ingest()
        token = self.grant()
        for query in (None, 5, "", "   ", "!!! ???", "x" * 501, ["a"]):
            with self.subTest(query=query), self.assertRaises(ValidationError):
                self.service.search(token, query)
        for limit in (0, 21, -1, True, "3", 2.5):
            with self.subTest(limit=limit), self.assertRaises(ValidationError):
                self.service.search(token, "marmalade", limit)
        for chunk_id in (None, 7, "", "abc", "../x", f"{'0' * 64}#L0.0", f"{'0' * 64}#L1.x", f"{'0' * 63}#L1.0", f"{'g' * 64}#L1.0"):
            with self.subTest(chunk_id=chunk_id), self.assertRaises(ValidationError):
                self.service.open_chunk(token, chunk_id)
        with self.assertRaises(NotFoundError):
            self.service.open_chunk(token, f"{'0' * 64}#L1.0")


if __name__ == "__main__":
    unittest.main()

import hashlib
import unittest

from coursework_agent.application.errors import NotFoundError
from coursework_agent.application.source_collection import MAX_SOURCES, SourceCollection, SourceRecord
from coursework_agent.domain import knowledge
from coursework_agent.domain.errors import ValidationError

A1 = "11111111-1111-4111-8111-111111111111"
A2 = "22222222-2222-4222-8222-222222222222"


def make_index(text: str) -> knowledge.KnowledgeIndex:
    segments = [(i, line) for i, line in enumerate(text.splitlines(), start=1) if line.strip()]
    return knowledge.build_index(hashlib.sha256(text.encode()).hexdigest(), len(segments), segments)


def record(source_id: str, filename: str, text: str, tenant="alice", assignment=A1) -> SourceRecord:
    return SourceRecord(tenant, assignment, source_id, filename, make_index(text))


FIXTURES = {
    "src-b": ("rubric.txt", "citrus rubric marks\ncitrus weighting details"),
    "src-a": ("brief.txt", "marmalade classifier report\noranges and citrus"),
}


def collection() -> SourceCollection:
    return SourceCollection("alice", A1, [
        record(source_id, filename, text)
        for source_id, (filename, text) in FIXTURES.items()
    ])


class BuildTests(unittest.TestCase):
    def test_sources_listing_is_sorted_and_bounded(self):
        c = collection()
        self.assertEqual([s["sourceId"] for s in c.sources], ["src-a", "src-b"])
        self.assertEqual(c.sources[0]["filename"], "brief.txt")
        self.assertEqual(c.sources[0]["sourceSha256"], hashlib.sha256(b"marmalade classifier report\noranges and citrus").hexdigest())
        with self.assertRaises(ValidationError):
            SourceCollection("alice", A1, [record(f"s{i}", "f.txt", "text") for i in range(MAX_SOURCES + 1)])

    def test_rejects_cross_tenant_cross_assignment_and_duplicates(self):
        good = record("src-a", "brief.txt", "text")
        for bad in (
            record("src-b", "b.txt", "text", tenant="bob"),
            record("src-b", "b.txt", "text", assignment=A2),
        ):
            with self.subTest(bad=bad.assignment_id + bad.tenant_id), self.assertRaises(ValidationError):
                SourceCollection("alice", A1, [good, bad])
        with self.assertRaises(ValidationError):
            SourceCollection("alice", A1, [good, record("src-a", "copy.txt", "other")])
        for tenant, assignment in (("", A1), ("alice", ""), (None, A1), ("alice", 5)):
            with self.subTest(tenant=tenant, assignment=assignment), self.assertRaises(ValidationError):
                SourceCollection(tenant, assignment, [good])


class SearchTests(unittest.TestCase):
    def test_merged_ranked_hits_carry_provenance(self):
        hits = collection().search("citrus")["hits"]
        self.assertEqual(len(hits), 3)
        self.assertEqual({h["sourceId"] for h in hits}, set(FIXTURES))
        for hit in hits:
            with self.subTest(hit=hit["id"]):
                filename, text = FIXTURES[hit["sourceId"]]
                sha = hashlib.sha256(text.encode()).hexdigest()
                self.assertEqual(hit["filename"], filename)
                self.assertEqual(hit["sourceSha256"], sha)
                self.assertTrue(hit["id"].startswith(sha + "#L"))
                self.assertEqual(hit["text"], text.splitlines()[hit["line"] - 1])
                self.assertIn("citrus", hit["text"])
                self.assertGreater(hit["score"], 0)
        scores = [h["score"] for h in hits]
        self.assertEqual(scores, sorted(scores, reverse=True))

    def test_deterministic_merge_and_limit(self):
        c = collection()
        self.assertEqual(c.search("citrus"), c.search("citrus"))
        self.assertEqual(len(c.search("citrus", 2)["hits"]), 2)
        self.assertEqual(c.search("no-such-term"), {"hits": [], "sourceCount": 2, "truncated": False})

    def test_tie_break_is_deterministic_by_source_and_chunk(self):
        c = SourceCollection("alice", A1, [
            record("src-b", "b.txt", "identical text"),
            record("src-a", "a.txt", "identical text"),
        ])
        hits = c.search("identical")["hits"]
        self.assertEqual([h["sourceId"] for h in hits], ["src-a", "src-b"])

    def test_invalid_query_and_limit_rejected(self):
        c = collection()
        for query in (None, "", "x" * 501):
            with self.subTest(query=query), self.assertRaises(ValidationError):
                c.search(query)
        for limit in (0, 21, True, "3", 2.5):
            with self.subTest(limit=limit), self.assertRaises(ValidationError):
                c.search("citrus", limit)


class OpenTests(unittest.TestCase):
    def test_exact_open_by_source_and_chunk(self):
        c = collection()
        hit = c.search("marmalade")["hits"][0]
        opened = c.open_chunk(hit["sourceId"], hit["id"])
        self.assertEqual(opened["text"], hit["text"])
        self.assertEqual((opened["sourceId"], opened["filename"]), ("src-a", "brief.txt"))
        self.assertEqual(opened["line"], 1)
        self.assertEqual(opened["sourceSha256"], hit["sourceSha256"])

    def test_open_rejects_wrong_source_and_unknown_chunk(self):
        c = collection()
        hits = c.search("citrus rubric")["hits"]
        hit = next(h for h in hits if h["sourceId"] == "src-b")
        with self.assertRaises(NotFoundError):
            c.open_chunk("src-a", hit["id"])
        with self.assertRaises(NotFoundError):
            c.open_chunk("missing", hit["id"])
        with self.assertRaises(NotFoundError):
            c.open_chunk("src-b", f"{'0' * 64}#L1.0")
        for bad in (None, 5, "", "abc"):
            with self.subTest(chunk_id=bad), self.assertRaises(ValidationError):
                c.open_chunk("src-b", bad)


if __name__ == "__main__":
    unittest.main()

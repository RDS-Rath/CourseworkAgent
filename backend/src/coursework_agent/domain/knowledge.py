from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any

from coursework_agent.domain.errors import ValidationError

MAX_CHUNK_CHARS = 800
MAX_CHUNKS = 2000
MAX_QUERY_CHARS = 500
MAX_QUERY_TERMS = 32
MAX_TOKEN_CHARS = 64
DEFAULT_RESULTS = 5
MAX_RESULTS = 20
CHUNK_ID_PATTERN = r"^[0-9a-f]{64}#L[1-9][0-9]{0,6}\.[0-9]{1,4}$"

_K1 = 1.5
_B = 0.75
_TOKEN = re.compile(r"\w+")
_CHUNK_ID = re.compile(CHUNK_ID_PATTERN)


@dataclass(frozen=True, slots=True)
class Chunk:
    id: str
    line: int
    part: int
    text: str


@dataclass(frozen=True, slots=True)
class KnowledgeIndex:
    """Immutable BM25 index over one source version. Never mutated after build_index returns."""

    sha256: str
    line_count: int
    truncated: bool
    chunks: tuple[Chunk, ...]
    term_freqs: tuple[Mapping[str, int], ...]
    doc_freq: Mapping[str, int]
    positions: Mapping[str, int]
    avg_length: float


def tokenize(text: str) -> list[str]:
    return [t for t in _TOKEN.findall(text.casefold()) if len(t) <= MAX_TOKEN_CHARS]


def _split(text: str) -> list[str]:
    pieces: list[str] = []
    while len(text) > MAX_CHUNK_CHARS:
        cut = text.rfind(" ", 0, MAX_CHUNK_CHARS + 1)
        if cut < MAX_CHUNK_CHARS // 2:
            cut = MAX_CHUNK_CHARS
        pieces.append(text[:cut].strip())
        text = text[cut:].strip()
    if text:
        pieces.append(text)
    return [p for p in pieces if p]


def build_index(sha256: str, line_count: int, segments: Sequence[tuple[int, str]]) -> KnowledgeIndex:
    chunks: list[Chunk] = []
    per_line: Counter[int] = Counter()
    truncated = False
    for line, text in segments:
        line = max(int(line), 1)
        for piece in _split(text.strip()):
            if len(chunks) >= MAX_CHUNKS:
                truncated = True
                break
            part = per_line[line]
            per_line[line] += 1
            chunks.append(Chunk(f"{sha256}#L{line}.{part}", line, part, piece))
        if truncated:
            break
    if not chunks:
        raise ValidationError("brief contains no text")
    freqs = tuple(MappingProxyType(dict(Counter(tokenize(c.text)))) for c in chunks)
    df: Counter[str] = Counter()
    for tf in freqs:
        df.update(tf.keys())
    total = sum(sum(tf.values()) for tf in freqs)
    return KnowledgeIndex(
        sha256=sha256,
        line_count=line_count,
        truncated=truncated,
        chunks=tuple(chunks),
        term_freqs=freqs,
        doc_freq=MappingProxyType(dict(df)),
        positions=MappingProxyType({c.id: i for i, c in enumerate(chunks)}),
        avg_length=total / len(chunks) or 1.0,
    )


def validate_query(query: object) -> list[str]:
    if not isinstance(query, str):
        raise ValidationError("query must be a string")
    if not query.strip() or len(query) > MAX_QUERY_CHARS:
        raise ValidationError(f"query must be 1-{MAX_QUERY_CHARS} characters")
    terms = list(dict.fromkeys(tokenize(query)))[:MAX_QUERY_TERMS]
    if not terms:
        raise ValidationError("query has no searchable terms")
    return terms


def validate_limit(limit: object) -> int:
    if limit is None:
        return DEFAULT_RESULTS
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= MAX_RESULTS:
        raise ValidationError(f"limit must be an integer from 1 to {MAX_RESULTS}")
    return limit


def validate_chunk_id(chunk_id: object) -> str:
    if not isinstance(chunk_id, str) or not _CHUNK_ID.match(chunk_id):
        raise ValidationError("id must be a chunk id returned by knowledge.search")
    return chunk_id


def search(index: KnowledgeIndex, query: object, limit: object = None) -> dict[str, Any]:
    terms = validate_query(query)
    count = validate_limit(limit)
    n = len(index.chunks)
    idf = {t: math.log(1 + (n - index.doc_freq[t] + 0.5) / (index.doc_freq[t] + 0.5)) for t in terms if t in index.doc_freq}
    scored: list[tuple[float, int]] = []
    for position, tf in enumerate(index.term_freqs):
        length = sum(tf.values())
        score = 0.0
        for term, weight in idf.items():
            freq = tf.get(term, 0)
            if freq:
                score += weight * freq * (_K1 + 1) / (freq + _K1 * (1 - _B + _B * length / index.avg_length))
        if score > 0:
            scored.append((score, position))
    scored.sort(key=lambda s: (-s[0], s[1]))
    hits = [
        {"id": c.id, "line": c.line, "score": round(score, 6), "text": c.text}
        for score, position in scored[:count]
        for c in (index.chunks[position],)
    ]
    return {"sourceSha256": index.sha256, "truncated": index.truncated, "hits": hits}


def open_chunk(index: KnowledgeIndex, chunk_id: object) -> dict[str, Any] | None:
    position = index.positions.get(validate_chunk_id(chunk_id))
    if position is None:
        return None
    chunk = index.chunks[position]
    return {
        "id": chunk.id,
        "sourceSha256": index.sha256,
        "line": chunk.line,
        "part": chunk.part,
        "text": chunk.text,
        "previous": index.chunks[position - 1].id if position > 0 else None,
        "next": index.chunks[position + 1].id if position + 1 < len(index.chunks) else None,
    }

"""Bind browser replies to the exact private run and its original questions."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from typing import Any

from coursework_agent.domain.errors import ValidationError
from coursework_agent.domain.generation import Plan, PlanItem

_MARKER = re.compile(r"\[TO BE COMPLETED BY STUDENT:\s*([^\]]+)\]", re.I)


@dataclass(frozen=True)
class Revision:
    parent: str
    plan: Plan
    drafts: dict[str, str]
    feedback: str


def prepare_revision(previous: dict[str, Any], packet: dict[str, Any], content: bytes) -> Revision:
    # Only the answers come from the client. Reconstruct the questions from the server's copy.
    trace = previous["trace"]
    parent = trace["runId"]
    if (not isinstance(packet, dict) or packet.get("version") != 1 or not parent
            or packet.get("runId") != parent or trace["sourceSha256"] != hashlib.sha256(content).hexdigest()
            or (trace.get("coverage") or {}).get("mode") != "full"):
        raise ValidationError("Review version or source does not match")
    artifacts = previous["artifacts"]
    raw = artifacts["plan"]
    plan = Plan(dropped=list(raw["dropped"]))
    for key in ("deliverables", "criteria", "assumptions", "optional"):
        for item in raw[key]:
            getattr(plan, key).append(PlanItem(item["id"], item["title"], item["description"], tuple(item["sources"])))
    prompts = {
        "criterion-" + row["id"]: row["criterion"] + "\n" + row["comment"]
        for row in artifacts["assessment"]["verdicts"] if row["verdict"] != "Met"
    }
    drafts = {}
    for doc in artifacts["deliverables"]:
        text = doc["markdown"]
        if not text:
            continue
        if hashlib.sha256(text.encode()).hexdigest() != doc["sha256"]:
            raise ValidationError("Draft has changed")
        body = text.rsplit("\n## Source references\n", 1)[0].removeprefix("# " + doc["title"] + "\n").strip()
        drafts[doc["id"]] = body
        for i, question in enumerate(_MARKER.findall(body)):
            prompts[f"{doc['id']}-{i}"] = doc["title"] + "\n" + question.strip()
    answers = {}
    rows = packet.get("responses")
    if not isinstance(rows, list) or not 1 <= len(rows) <= len(prompts):
        raise ValidationError("Provide at least one reply to an open question")
    for row in rows:
        if not isinstance(row, dict):
            raise ValidationError("Invalid response")
        key, text = row.get("id"), row.get("answer")
        if (not isinstance(key, str) or key not in prompts or key in answers or not isinstance(text, str)
                or not text.strip() or len(text) > 6000):
            raise ValidationError("Invalid response")
        answers[key] = {"question": prompts[key], "answer": text.strip()}
    feedback = json.dumps(answers, ensure_ascii=False)
    if len(feedback) > 48000:
        raise ValidationError("Shorten replies or review them in batches")
    return Revision(parent, plan, drafts, feedback)

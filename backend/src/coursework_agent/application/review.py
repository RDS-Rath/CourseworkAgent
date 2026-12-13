from __future__ import annotations

import logging
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from coursework_agent.domain.review import (
    LABEL,
    MODE,
    AssessmentAnalyst,
    EvidenceGrader,
    Grader,
    RequirementsPlanner,
    ReviewRequest,
    Worker,
    failed_result,
    normalise,
)

logger = logging.getLogger(__name__)


class ReviewOrchestrator:
    """Run independent specialist workers in parallel, then an independent grader over their results."""

    def __init__(
        self,
        workers: Sequence[Worker] | None = None,
        grader: Grader | None = None,
        timeout: float = 5.0,
    ) -> None:
        self._workers = tuple(workers) if workers is not None else (RequirementsPlanner(), AssessmentAnalyst())
        self._grader = grader or EvidenceGrader()
        self._timeout = timeout

    def review(self, request: ReviewRequest) -> dict[str, Any]:
        pool = ThreadPoolExecutor(max_workers=max(1, len(self._workers)))
        try:
            futures = [pool.submit(worker.run, request) for worker in self._workers]
            roles = [self._collect(worker, future) for worker, future in zip(self._workers, futures)]
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
        try:
            grader = normalise(self._grader.role, self._grader.title, self._grader.run(request, roles))
        except Exception as error:
            logger.error("review grader failed: %s", type(error).__name__)
            grader = failed_result(self._grader.role, self._grader.title)
        return {"mode": MODE, "label": LABEL, "context": request.context(), "roles": roles, "grader": grader}

    def _collect(self, worker: Worker, future: Any) -> dict[str, Any]:
        try:
            return normalise(worker.role, worker.title, future.result(timeout=self._timeout))
        except Exception as error:
            logger.error("review worker %s failed: %s", worker.role, type(error).__name__)
            return failed_result(worker.role, worker.title)

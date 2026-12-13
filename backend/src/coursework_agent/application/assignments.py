from __future__ import annotations

from typing import Any

from coursework_agent.application.errors import ConflictError, NotFoundError
from coursework_agent.application.ports import AssignmentRepository, UploadStorage
from coursework_agent.application.review import ReviewOrchestrator
from coursework_agent.domain.review import ReviewRequest
from coursework_agent.domain.assignments import Assignment, is_valid_assignment_id, new_assignment
from coursework_agent.domain.brief import MAX_BRIEF_BYTES, SUPPORTED_EXTENSIONS, extract_brief
from coursework_agent.domain.errors import ValidationError


class AssignmentService:
    def __init__(
        self,
        repository: AssignmentRepository,
        storage: UploadStorage,
        reviewer: ReviewOrchestrator | None = None,
    ) -> None:
        self._repository = repository
        self._storage = storage
        self._reviewer = reviewer or ReviewOrchestrator()

    def list_assignments(self, owner: str) -> list[Assignment]:
        return sorted(self._repository.list(owner), key=lambda a: (a.createdAt, a.id))

    def get_brief(self, owner: str, assignment_id: str) -> dict[str, Any]:
        assignment = self.get_assignment(owner, assignment_id)
        if assignment.status != "uploaded":
            raise ConflictError("Finish uploading the brief before reviewing requirements.")
        if (assignment.size > MAX_BRIEF_BYTES
                or assignment.filename.rsplit(".", 1)[-1].lower() not in SUPPORTED_EXTENSIONS):
            raise ValidationError("Use a UTF-8 TXT, Markdown or HTML brief up to 256 KiB.")
        brief = extract_brief(assignment.filename, self._storage.read_upload(owner, assignment))
        request = ReviewRequest(
            title=assignment.title,
            module=assignment.module,
            university=assignment.university,
            findings=tuple(brief["findings"]),
            line_count=brief["lineCount"],
            truncated=brief["truncated"],
        )
        return {**brief, "context": assignment.context(), "review": self._reviewer.review(request)}

    def create_assignment(self, owner: str, payload: object) -> tuple[Assignment, dict[str, Any], bool]:
        """Return (assignment, upload, created). Replays of an identical request are idempotent."""
        candidate = new_assignment(payload)
        created = self._repository.create(owner, candidate)
        assignment = candidate
        if not created:
            existing = self._repository.get(owner, candidate.id)
            if existing is None or not existing.same_request(candidate):
                raise ConflictError("assignment id already exists with different details")
            if existing.status != "pending":
                raise ConflictError("assignment has already been uploaded")
            assignment = existing
        return assignment, self._storage.create_upload(owner, assignment), created

    def get_assignment(self, owner: str, assignment_id: str) -> Assignment:
        if not is_valid_assignment_id(assignment_id):
            raise NotFoundError("assignment not found")
        assignment = self._repository.get(owner, assignment_id)
        if assignment is None:
            raise NotFoundError("assignment not found")
        if assignment.status == "pending" and self._storage.object_size(owner, assignment_id) == assignment.size:
            self._repository.mark_uploaded(owner, assignment_id)
            assignment = self._repository.get(owner, assignment_id)
            if assignment is None:
                raise NotFoundError("assignment not found")
        return assignment

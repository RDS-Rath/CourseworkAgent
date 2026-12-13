from coursework_agent.domain.errors import DomainError


class UnauthorizedError(DomainError):
    pass


class NotFoundError(DomainError):
    pass


class ConflictError(DomainError):
    pass


class ProviderError(DomainError):
    """A completion provider failed, was disabled, or exceeded its budget. Messages never include secrets."""


class ToolError(DomainError):
    """A knowledge tool call failed."""

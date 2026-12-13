from coursework_agent.domain.errors import DomainError


class UnauthorizedError(DomainError):
    pass


class NotFoundError(DomainError):
    pass


class ConflictError(DomainError):
    pass

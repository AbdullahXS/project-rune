from typing import Any, Literal

from pydantic import BaseModel


class ErrorBody(BaseModel):
    code: str
    message: str
    details: Any = None


class ErrorEnvelope(BaseModel):
    error: ErrorBody


class RevisionConflictDetails(BaseModel):
    current_revision: int
    base_revision: int


class RevisionConflictBody(BaseModel):
    code: Literal["revision_conflict"]
    message: str
    details: RevisionConflictDetails


class RevisionConflictEnvelope(BaseModel):
    """409 body of PUT /projects/{id}/document: the server's current revision is in details."""

    error: RevisionConflictBody

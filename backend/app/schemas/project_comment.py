import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.org import FromRow

Words = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
Place = Annotated[str, StringConstraints(min_length=1, max_length=64)]


class ProjectCommentIn(BaseModel):
    body: Words
    mentions: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    # An answer takes the place of what it answers.
    parent_id: uuid.UUID | None = None
    page_id: Place | None = None
    node_id: Place | None = None


class ProjectCommentEdit(BaseModel):
    body: Words
    mentions: list[uuid.UUID] = Field(default_factory=list, max_length=50)


class ProjectCommentOut(FromRow):
    id: uuid.UUID
    project_id: uuid.UUID
    parent_id: uuid.UUID | None
    page_id: str | None
    node_id: str | None
    body: str
    mentions: list[uuid.UUID]
    author_id: uuid.UUID
    author_name: str | None = None
    resolved_at: datetime | None
    edited_at: datetime | None
    # Kept without its words while there are answers to it.
    deleted_at: datetime | None
    created_at: datetime


class Colleague(BaseModel):
    user_id: uuid.UUID
    name: str


class ProjectTalk(BaseModel):
    # Null for a personal project, which nobody can comment on.
    org_id: uuid.UUID | None
    can_comment: bool
    # May remove what others wrote.
    can_manage: bool
    people: list[Colleague]
    comments: list[ProjectCommentOut]

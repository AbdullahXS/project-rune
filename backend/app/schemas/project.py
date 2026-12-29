import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ProjectKind = Literal["website", "ui", "graphic"]
SnapshotReasonLiteral = Literal["manual", "auto", "pre_ai"]


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    kind: ProjectKind = "website"
    folder: str | None = Field(default=None, max_length=200)
    document: dict[str, Any] | None = None


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    folder: str | None = Field(default=None, max_length=200)


class ProjectSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    kind: str
    folder: str | None
    schema_version: int
    revision: int
    created_at: datetime
    updated_at: datetime
    # Null for personal projects.
    org_id: uuid.UUID | None = None
    workspace_id: uuid.UUID | None = None
    # In lists only. Null for guests, and while nobody has saved it since 0.5.0.
    changed_by_name: str | None = None


class ProjectOut(ProjectSummary):
    document: dict[str, Any]
    # Of the reader in its organisation. Null for personal projects.
    role: str | None = None


class ProjectPage(BaseModel):
    items: list[ProjectSummary]
    next_cursor: str | None = None


class DocumentPut(BaseModel):
    base_revision: int = Field(ge=1)
    document: dict[str, Any]


class RevisionOut(BaseModel):
    revision: int
    updated_at: datetime
    # Of the writer in the organisation. Null for personal projects.
    role: str | None = None


class SnapshotCreate(BaseModel):
    label: str = Field(default="", max_length=200)
    reason: SnapshotReasonLiteral = "manual"


class SnapshotSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    revision: int
    label: str
    reason: str
    created_by: uuid.UUID
    created_at: datetime
    # In lists only: who kept it, or whose work an automatic one is. Null for guests, who do not
    # see the people of the organisation.
    author: str | None = None


class SnapshotOut(SnapshotSummary):
    document: dict[str, Any]


class OrgProjectCreate(ProjectCreate):
    workspace_id: uuid.UUID


class ProjectMove(BaseModel):
    workspace_id: uuid.UUID

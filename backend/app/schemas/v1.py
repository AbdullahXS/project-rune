"""Public API v1 bodies. These are a contract: add fields, never remove or retype them
(see docs/developers/versioning.md). `tests/unit/test_public_contract.py` enforces it."""

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class V1Model(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class V1In(BaseModel):
    model_config = ConfigDict(extra="forbid")


Priority = Literal["low", "normal", "high", "urgent"]
JobStatus = Literal[
    "backlog",
    "in_production",
    "in_review",
    "changes_requested",
    "approved",
    "delivered",
    "cancelled",
]
ProjectKind = Literal["website", "ui", "graphic"]


class V1Caller(V1Model):
    organisation_id: uuid.UUID
    kind: Literal["key", "extension"]
    scopes: list[str]
    workspace_ids: list[uuid.UUID] | None


class V1Workspace(V1Model):
    id: uuid.UUID
    name: str
    client_id: uuid.UUID | None
    archived: bool


class V1WorkspaceList(V1Model):
    items: list[V1Workspace]


class V1Project(V1Model):
    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str
    kind: str
    revision: int
    created_at: datetime
    updated_at: datetime


class V1ProjectPage(V1Model):
    items: list[V1Project]
    next_cursor: str | None


class V1ProjectCreate(V1In):
    workspace_id: uuid.UUID
    name: str = Field(min_length=1, max_length=200)
    kind: ProjectKind = "website"
    document: dict[str, Any] | None = None


class V1Document(V1Model):
    revision: int
    document: dict[str, Any]


class V1DocumentPut(V1In):
    base_revision: int = Field(ge=1)
    document: dict[str, Any]


class V1Revision(V1Model):
    revision: int
    updated_at: datetime


class V1Resource(V1Model):
    id: uuid.UUID
    workspace_id: uuid.UUID | None
    name: str
    kind: str
    tags: list[str]
    mime: str
    bytes: int
    width: int | None
    height: int | None
    sha256: str
    created_at: datetime


class V1ResourcePage(V1Model):
    items: list[V1Resource]
    next_cursor: str | None


class V1Client(V1Model):
    id: uuid.UUID
    name: str


class V1ClientPage(V1Model):
    items: list[V1Client]
    next_cursor: str | None


class V1Request(V1Model):
    id: uuid.UUID
    workspace_id: uuid.UUID
    title: str
    category: str
    description: str
    priority: Priority
    wanted_by: date | None
    status: Literal["submitted", "accepted", "declined", "withdrawn"]
    job_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime


class V1RequestPage(V1Model):
    items: list[V1Request]
    next_cursor: str | None


class V1RequestCreate(V1In):
    workspace_id: uuid.UUID
    title: str = Field(min_length=1, max_length=200)
    category: str = Field(default="", max_length=80)
    description: str = Field(default="", max_length=10_000)
    priority: Priority = "normal"
    wanted_by: date | None = None


class V1Job(V1Model):
    id: uuid.UUID
    workspace_id: uuid.UUID
    title: str
    description: str
    priority: Priority
    due_date: date | None
    status: JobStatus
    project_id: uuid.UUID | None
    version: int
    assignee_ids: list[uuid.UUID]
    created_at: datetime
    updated_at: datetime


class V1JobPage(V1Model):
    items: list[V1Job]
    next_cursor: str | None


class V1JobCreate(V1In):
    workspace_id: uuid.UUID
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=10_000)
    priority: Priority = "normal"
    due_date: date | None = None
    project_id: uuid.UUID | None = None


class V1JobUpdate(V1In):
    version: int = Field(ge=1)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=10_000)
    priority: Priority | None = None
    due_date: date | None = None


class V1Transition(V1In):
    to: JobStatus
    version: int | None = Field(default=None, ge=1)


class V1Review(V1Model):
    id: uuid.UUID
    workspace_id: uuid.UUID
    project_id: uuid.UUID
    job_id: uuid.UUID | None
    title: str
    round: int
    status: Literal["open", "approved", "changes_requested", "superseded", "cancelled"]
    due_date: date | None
    created_at: datetime
    decided_at: datetime | None


class V1ReviewPage(V1Model):
    items: list[V1Review]
    next_cursor: str | None


class V1Delivery(V1Model):
    id: uuid.UUID
    workspace_id: uuid.UUID
    job_id: uuid.UUID | None
    title: str
    status: Literal["draft", "ready", "sent"]
    sent_at: datetime | None
    created_at: datetime


class V1DeliveryFile(V1Model):
    id: uuid.UUID
    path: str
    format: str
    width: int | None
    height: int | None
    bytes: int
    sha256: str
    approval_status: str | None


class V1DeliveryDetail(V1Delivery):
    files: list[V1DeliveryFile]


class V1DeliveryPage(V1Model):
    items: list[V1Delivery]
    next_cursor: str | None

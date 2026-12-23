"""Requests, briefs, jobs, tasks, discussion, procedures."""

import uuid
from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.schemas.org import FromRow, Name, Patch
from app.services.job_states import Status

Priority = Literal["low", "normal", "high", "urgent"]
RequestStatus = Literal["submitted", "accepted", "declined", "withdrawn"]
Recurrence = Literal["daily", "weekly", "monthly"]
Title300 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Body = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10_000)]
LongText = Field(default="", max_length=10_000)


class Deliverable(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    format: str = Field(default="", max_length=40)
    width: int | None = Field(default=None, ge=1, le=100_000)
    height: int | None = Field(default=None, ge=1, le=100_000)
    quantity: int = Field(default=1, ge=1, le=1000)


class BriefContent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    objective: str = LongText
    audience: str = LongText
    key_message: str = LongText
    tone: str = Field(default="", max_length=500)
    deliverables: list[Deliverable] = Field(default_factory=list, max_length=100)
    constraints: str = LongText
    references: list[Annotated[str, StringConstraints(max_length=2000)]] = Field(
        default_factory=list, max_length=50
    )


class BriefOut(BaseModel):
    content: BriefContent
    request_id: uuid.UUID | None
    job_id: uuid.UUID | None
    updated_at: datetime | None


class TemplateIn(BaseModel):
    name: Name
    content: BriefContent = Field(default_factory=BriefContent)


class TemplateOut(FromRow):
    id: uuid.UUID
    name: str
    content: BriefContent
    created_at: datetime


class RequestCreate(BaseModel):
    workspace_id: uuid.UUID
    title: Name
    category: str = Field(default="", max_length=80)
    description: str = LongText
    priority: Priority = "normal"
    wanted_by: date | None = None
    brief: BriefContent | None = None


class RequestUpdate(Patch):
    _nullable: tuple[str, ...] = ("wanted_by",)

    title: Name | None = None
    category: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=10_000)
    priority: Priority | None = None
    wanted_by: date | None = None


class DeclineIn(BaseModel):
    reason: Body


class AttachmentOut(BaseModel):
    id: uuid.UUID
    filename: str
    mime: str
    bytes: int
    created_at: datetime


class RequestOut(FromRow):
    id: uuid.UUID
    workspace_id: uuid.UUID
    title: str
    category: str
    description: str
    priority: Priority
    wanted_by: date | None
    status: RequestStatus
    decline_reason: str
    created_by: uuid.UUID
    job_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime


class RequestPage(BaseModel):
    items: list[RequestOut]
    next_cursor: str | None = None


class JobCreate(BaseModel):
    workspace_id: uuid.UUID
    title: Name
    description: str = LongText
    priority: Priority = "normal"
    due_date: date | None = None
    project_id: uuid.UUID | None = None
    assignee_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    stakeholder_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)


class JobUpdate(Patch):
    _nullable: tuple[str, ...] = ("due_date", "project_id")

    version: int = Field(ge=1)  # the version you edited; a stale one answers 409
    title: Name | None = None
    description: str | None = Field(default=None, max_length=10_000)
    priority: Priority | None = None
    due_date: date | None = None
    project_id: uuid.UUID | None = None
    position: float | None = None
    assignee_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)
    stakeholder_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)


class TransitionIn(BaseModel):
    to: Status
    version: int | None = Field(default=None, ge=1)


class JobProjectIn(BaseModel):
    name: Name | None = None
    kind: Literal["website", "ui", "graphic"] | None = None


class JobOut(FromRow):
    id: uuid.UUID
    workspace_id: uuid.UUID
    title: str
    description: str
    priority: Priority
    due_date: date | None
    status: Status
    project_id: uuid.UUID | None
    position: float
    version: int
    created_by: uuid.UUID
    created_at: datetime
    updated_at: datetime
    assignee_ids: list[uuid.UUID] = Field(default_factory=list)
    stakeholder_ids: list[uuid.UUID] = Field(default_factory=list)
    tasks_total: int = 0
    tasks_done: int = 0


class JobPage(BaseModel):
    items: list[JobOut]
    next_cursor: str | None = None


class TaskCreate(BaseModel):
    title: Title300
    assignee_id: uuid.UUID | None = None
    due_date: date | None = None
    position: float = 0


class TaskUpdate(Patch):
    _nullable: tuple[str, ...] = ("assignee_id", "due_date")

    title: Title300 | None = None
    assignee_id: uuid.UUID | None = None
    due_date: date | None = None
    position: float | None = None
    done: bool | None = None


class TaskOut(FromRow):
    id: uuid.UUID
    job_id: uuid.UUID
    title: str
    assignee_id: uuid.UUID | None
    due_date: date | None
    position: float
    done_at: datetime | None
    created_at: datetime


class JobCommentIn(BaseModel):
    body: Body
    mentions: list[uuid.UUID] = Field(default_factory=list, max_length=50)


class JobCommentOut(FromRow):
    id: uuid.UUID
    job_id: uuid.UUID
    author_id: uuid.UUID
    body: str
    mentions: list[uuid.UUID]
    edited_at: datetime | None
    deleted_at: datetime | None
    created_at: datetime


class WeekLoad(BaseModel):
    week: date | None  # Monday of the due week; null for undated work
    jobs: int
    tasks: int


class MemberLoad(BaseModel):
    user_id: uuid.UUID
    display_name: str
    open_jobs: int
    open_tasks: int
    overdue_jobs: int
    overdue_tasks: int
    weeks: list[WeekLoad]


class ProcedureTask(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Title300
    assignee_id: uuid.UUID | None = None
    due_offset_days: int | None = Field(default=None, ge=0, le=3650)


class ProcedureIn(BaseModel):
    workspace_id: uuid.UUID
    name: Name
    title_template: Name  # "{date}" becomes the occurrence date
    description: str = LongText
    priority: Priority = "normal"
    due_offset_days: int | None = Field(default=None, ge=0, le=3650)
    assignee_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    tasks: list[ProcedureTask] = Field(default_factory=list, max_length=100)
    brief: BriefContent | None = None
    recurrence: Recurrence | None = None
    timezone: str = Field(default="UTC", max_length=64)
    start: datetime | None = None  # local wall-clock time of the first occurrence
    active: bool = True

    @field_validator("start")
    @classmethod
    def _local(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is not None:
            raise ValueError("start is a local time in `timezone`: send it without an offset")
        return value


class ProcedureOut(FromRow):
    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str
    title_template: str
    description: str
    priority: Priority
    due_offset_days: int | None
    assignee_ids: list[uuid.UUID]
    tasks: list[dict[str, Any]]
    brief: dict[str, Any]
    recurrence: Recurrence | None
    timezone: str
    start: datetime | None = Field(validation_alias="anchor")
    next_run_at: datetime | None
    active: bool
    created_at: datetime


class PresetIn(BaseModel):
    kind: Literal["export", "naming"]
    name: Name
    config: dict[str, Any] = Field(default_factory=dict)


class PresetOut(FromRow):
    id: uuid.UUID
    kind: str
    name: str
    config: dict[str, Any]
    created_at: datetime


class PreferencePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    in_app: bool | None = None
    email: bool | None = None


class Preference(BaseModel):
    in_app: bool
    email: bool


class SearchHit(BaseModel):
    type: Literal["project", "job", "request", "client", "resource", "delivery"]
    id: uuid.UUID
    title: str
    workspace_id: uuid.UUID | None

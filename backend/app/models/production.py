"""Requests, briefs, jobs, tasks, procedures and the settings around them."""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Date,
    DateTime,
    Double,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_col, uuid_pk
from app.models.organisation import org_fk


def ref(target: str, ondelete: str = "CASCADE", **kw: Any) -> Mapped[Any]:
    return mapped_column(ForeignKey(f"{target}.id", ondelete=ondelete), **kw)


def stamp() -> Mapped[datetime | None]:
    return mapped_column(DateTime(timezone=True))


def moment(clock: bool = False) -> Mapped[datetime]:
    default = func.clock_timestamp() if clock else func.now()
    return mapped_column(DateTime(timezone=True), server_default=default)


def text_field(length: int | None = None, default: str | None = None) -> Mapped[str]:
    kind = String(length) if length else Text
    return mapped_column(kind, default=default, server_default=default)


def uuid_list() -> Mapped[list[uuid.UUID]]:
    return mapped_column(ARRAY(UUID(as_uuid=True)), default=list, server_default="{}")


class Procedure(Base):
    __tablename__ = "procedures"
    __table_args__ = (Index("ix_procedures_due", "next_run_at"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    workspace_id: Mapped[uuid.UUID] = ref("workspaces")
    name: Mapped[str] = text_field(200)
    title_template: Mapped[str] = text_field(200)
    description: Mapped[str] = text_field(default="")
    priority: Mapped[str] = text_field(8, "normal")
    due_offset_days: Mapped[int | None]
    assignee_ids: Mapped[list[uuid.UUID]] = uuid_list()
    tasks: Mapped[list[Any]] = mapped_column(JSONB, default=list, server_default="[]")
    brief: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    recurrence: Mapped[str | None] = mapped_column(String(8))
    timezone: Mapped[str] = text_field(64, "UTC")
    anchor: Mapped[datetime | None] = mapped_column(DateTime(timezone=False))  # local wall clock
    next_run_at: Mapped[datetime | None] = stamp()
    active: Mapped[bool] = mapped_column(default=True, server_default="true")
    created_by: Mapped[uuid.UUID] = ref("users")
    created_at: Mapped[datetime] = created_at_col()


class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (
        Index("ix_jobs_org_board", "org_id", "position", "id"),
        Index("ix_jobs_org_created", "org_id", "created_at", "id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    workspace_id: Mapped[uuid.UUID] = ref("workspaces")
    title: Mapped[str] = text_field(200)
    description: Mapped[str] = text_field(default="")
    priority: Mapped[str] = text_field(8, "normal")
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = text_field(20, "backlog")
    project_id: Mapped[uuid.UUID | None] = ref("projects", "SET NULL")
    position: Mapped[float] = mapped_column(Double, default=0, server_default="0")
    version: Mapped[int] = mapped_column(default=1, server_default="1")
    created_by: Mapped[uuid.UUID] = ref("users")
    due_soon_sent_for: Mapped[date | None] = mapped_column(Date)
    updated_at: Mapped[datetime] = moment()
    created_at: Mapped[datetime] = created_at_col()


class ProcedureRun(Base):
    __tablename__ = "procedure_runs"
    __table_args__ = (
        UniqueConstraint("procedure_id", "occurrence", name="uq_procedure_runs_occurrence"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    procedure_id: Mapped[uuid.UUID] = ref("procedures")
    occurrence: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    job_id: Mapped[uuid.UUID] = ref("jobs")
    created_at: Mapped[datetime] = created_at_col()


class JobPerson(Base):
    __tablename__ = "job_people"
    __table_args__ = (
        UniqueConstraint("job_id", "user_id", "role", name="uq_job_people_job_user_role"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    job_id: Mapped[uuid.UUID] = ref("jobs")
    user_id: Mapped[uuid.UUID] = ref("users", index=True)
    role: Mapped[str] = mapped_column(String(12))  # assignee | stakeholder
    created_at: Mapped[datetime] = created_at_col()


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    job_id: Mapped[uuid.UUID] = ref("jobs", index=True)
    title: Mapped[str] = text_field(300)
    assignee_id: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    due_date: Mapped[date | None] = mapped_column(Date)
    position: Mapped[float] = mapped_column(Double, default=0, server_default="0")
    done_at: Mapped[datetime | None] = stamp()
    due_soon_sent_for: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = created_at_col()


class JobComment(Base):
    __tablename__ = "job_comments"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    job_id: Mapped[uuid.UUID] = ref("jobs", index=True)
    author_id: Mapped[uuid.UUID] = ref("users")
    body: Mapped[str] = text_field()
    mentions: Mapped[list[uuid.UUID]] = uuid_list()
    edited_at: Mapped[datetime | None] = stamp()
    deleted_at: Mapped[datetime | None] = stamp()
    created_at: Mapped[datetime] = moment(clock=True)


class Request(Base):
    __tablename__ = "requests"
    __table_args__ = (Index("ix_requests_org_created", "org_id", "created_at", "id"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    workspace_id: Mapped[uuid.UUID] = ref("workspaces")
    title: Mapped[str] = text_field(200)
    category: Mapped[str] = text_field(80, "")
    description: Mapped[str] = text_field(default="")
    priority: Mapped[str] = text_field(8, "normal")
    wanted_by: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = text_field(12, "submitted")
    decline_reason: Mapped[str] = text_field(default="")
    created_by: Mapped[uuid.UUID] = ref("users")
    job_id: Mapped[uuid.UUID | None] = ref("jobs", "SET NULL")
    updated_at: Mapped[datetime] = moment()
    created_at: Mapped[datetime] = created_at_col()


class RequestAttachment(Base):
    __tablename__ = "request_attachments"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    request_id: Mapped[uuid.UUID] = ref("requests", index=True)
    blob_id: Mapped[uuid.UUID] = ref("blobs", "RESTRICT")
    filename: Mapped[str] = text_field(200)
    uploaded_by: Mapped[uuid.UUID] = ref("users")
    created_at: Mapped[datetime] = created_at_col()


class Brief(Base):
    __tablename__ = "briefs"
    __table_args__ = (
        UniqueConstraint("request_id", name="uq_briefs_request_id"),
        UniqueConstraint("job_id", name="uq_briefs_job_id"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    request_id: Mapped[uuid.UUID | None] = ref("requests")
    job_id: Mapped[uuid.UUID | None] = ref("jobs")
    content: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    updated_at: Mapped[datetime] = moment()
    created_at: Mapped[datetime] = created_at_col()


class BriefTemplate(Base):
    __tablename__ = "brief_templates"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    name: Mapped[str] = text_field(200)
    content: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    created_at: Mapped[datetime] = created_at_col()


class Preset(Base):
    __tablename__ = "presets"
    __table_args__ = (UniqueConstraint("org_id", "kind", "name", name="uq_presets_org_kind_name"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    kind: Mapped[str] = mapped_column(String(8))  # export | naming
    name: Mapped[str] = text_field(200)
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    created_at: Mapped[datetime] = created_at_col()


class NotificationPreference(Base):
    __tablename__ = "notification_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    preferences: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")

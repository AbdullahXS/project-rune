import uuid
from collections.abc import Collection
from datetime import date, datetime
from typing import Any

from sqlalchemy import Date, cast, delete, func, literal, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Blob,
    Brief,
    Job,
    JobPerson,
    Membership,
    Procedure,
    ProcedureRun,
    Request,
    RequestAttachment,
    Task,
    User,
)

FAR_FUTURE = date(9999, 12, 31)


async def list_requests(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    status: str | None,
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Request]:
    stmt = select(Request).where(Request.org_id == org_id, Request.workspace_id.in_(workspace_ids))
    if status:
        stmt = stmt.where(Request.status == status)
    if after:
        stmt = stmt.where(tuple_(Request.created_at, Request.id) < tuple_(*after))
    stmt = stmt.order_by(Request.created_at.desc(), Request.id.desc()).limit(limit)
    return list((await session.scalars(stmt)).all())


async def attachments(
    session: AsyncSession, org_id: uuid.UUID, request_id: uuid.UUID
) -> list[tuple[RequestAttachment, Blob]]:
    stmt = (
        select(RequestAttachment, Blob)
        .join(Blob, Blob.id == RequestAttachment.blob_id)
        .where(RequestAttachment.org_id == org_id, RequestAttachment.request_id == request_id)
        .order_by(RequestAttachment.created_at, RequestAttachment.id)
    )
    return [(a, b) for a, b in (await session.execute(stmt)).all()]


async def brief_for(
    session: AsyncSession,
    org_id: uuid.UUID,
    *,
    request_id: uuid.UUID | None = None,
    job_id: uuid.UUID | None = None,
) -> Brief | None:
    where = Brief.request_id == request_id if request_id else Brief.job_id == job_id
    return await session.scalar(select(Brief).where(Brief.org_id == org_id, where))


# Board ordering and listing: each sort is (column expression, descending, cursor parser).
JOB_SORTS: dict[str, tuple[Any, bool]] = {
    "created": (Job.created_at, True),
    "board": (Job.position, False),
    "due": (func.coalesce(Job.due_date, cast(literal(FAR_FUTURE), Date)), False),
}


async def list_jobs(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    *,
    statuses: Collection[str],
    assignee_id: uuid.UUID | None,
    priority: str | None,
    text: str | None,
    due_before: date | None,
    sort: str,
    limit: int,
    after: tuple[Any, uuid.UUID] | None,
) -> list[tuple[Job, Any]]:
    column, descending = JOB_SORTS[sort]
    stmt = select(Job, column.label("sort_value")).where(
        Job.org_id == org_id, Job.workspace_id.in_(workspace_ids)
    )
    if statuses:
        stmt = stmt.where(Job.status.in_(statuses))
    if assignee_id:
        stmt = stmt.where(
            Job.id.in_(
                select(JobPerson.job_id).where(
                    JobPerson.org_id == org_id,
                    JobPerson.user_id == assignee_id,
                    JobPerson.role == "assignee",
                )
            )
        )
    if priority:
        stmt = stmt.where(Job.priority == priority)
    if text:
        stmt = stmt.where(Job.title.icontains(text, autoescape=True))
    if due_before:
        stmt = stmt.where(Job.due_date <= due_before)
    if after:
        key = tuple_(column, Job.id)
        stmt = stmt.where(key < tuple_(*after) if descending else key > tuple_(*after))
    order = (column.desc(), Job.id.desc()) if descending else (column.asc(), Job.id.asc())
    stmt = stmt.order_by(*order).limit(limit)
    return [(row[0], row[1]) for row in (await session.execute(stmt)).all()]


async def people(
    session: AsyncSession, org_id: uuid.UUID, job_ids: Collection[uuid.UUID]
) -> list[JobPerson]:
    stmt = select(JobPerson).where(JobPerson.org_id == org_id, JobPerson.job_id.in_(job_ids))
    return list((await session.scalars(stmt.order_by(JobPerson.created_at, JobPerson.id))).all())


async def remove_people(
    session: AsyncSession, job_id: uuid.UUID, role: str, user_ids: Collection[uuid.UUID]
) -> None:
    await session.execute(
        delete(JobPerson).where(
            JobPerson.job_id == job_id, JobPerson.role == role, JobPerson.user_id.in_(user_ids)
        )
    )


async def task_counts(
    session: AsyncSession, org_id: uuid.UUID, job_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, tuple[int, int]]:
    stmt = (
        select(Task.job_id, func.count(), func.count(Task.done_at))
        .where(Task.org_id == org_id, Task.job_id.in_(job_ids))
        .group_by(Task.job_id)
    )
    return {job: (total, done) for job, total, done in (await session.execute(stmt)).all()}


async def open_assignments(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    open_statuses: Collection[str],
) -> tuple[list[tuple[uuid.UUID, date | None]], list[tuple[uuid.UUID, date | None]]]:
    """(user, due date) for every open job assignment and every open task."""
    live = (
        Job.org_id == org_id,
        Job.workspace_id.in_(workspace_ids),
        Job.status.in_(open_statuses),
    )
    jobs = (
        select(JobPerson.user_id, Job.due_date)
        .join(Job, Job.id == JobPerson.job_id)
        .where(*live, JobPerson.role == "assignee")
    )
    tasks = (
        select(Task.assignee_id, Task.due_date)
        .join(Job, Job.id == Task.job_id)
        .where(*live, Task.done_at.is_(None), Task.assignee_id.is_not(None))
    )
    return (
        [(u, d) for u, d in (await session.execute(jobs)).all()],
        [(u, d) for u, d in (await session.execute(tasks)).all()],
    )


async def staff(session: AsyncSession, org_id: uuid.UUID) -> list[tuple[Membership, str]]:
    stmt = (
        select(Membership, User.display_name)
        .join(User, User.id == Membership.user_id)
        .where(
            Membership.org_id == org_id,
            Membership.status == "active",
            Membership.role != "guest",
        )
        .order_by(User.display_name, User.id)
    )
    return [(m, n) for m, n in (await session.execute(stmt)).all()]


# Periodic work (system role: the worker is not inside one organisation).


async def claim_due_procedure(session: AsyncSession, now: datetime) -> Procedure | None:
    return await session.scalar(
        select(Procedure)
        .where(
            Procedure.active,
            Procedure.recurrence.is_not(None),
            Procedure.next_run_at <= now,
        )
        .order_by(Procedure.next_run_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    )


async def run_exists(session: AsyncSession, procedure_id: uuid.UUID, occurrence: datetime) -> bool:
    return bool(
        await session.scalar(
            select(ProcedureRun.id).where(
                ProcedureRun.procedure_id == procedure_id, ProcedureRun.occurrence == occurrence
            )
        )
    )


async def jobs_due_soon(session: AsyncSession, until: date, statuses: Collection[str]) -> list[Job]:
    stmt = (
        select(Job)
        .where(
            Job.status.in_(statuses),
            Job.due_date <= until,
            (Job.due_soon_sent_for.is_(None)) | (Job.due_soon_sent_for != Job.due_date),
        )
        .limit(200)
        .with_for_update(skip_locked=True)
    )
    return list((await session.scalars(stmt)).all())


async def tasks_due_soon(session: AsyncSession, until: date) -> list[Task]:
    stmt = (
        select(Task)
        .where(
            Task.done_at.is_(None),
            Task.assignee_id.is_not(None),
            Task.due_date <= until,
            (Task.due_soon_sent_for.is_(None)) | (Task.due_soon_sent_for != Task.due_date),
        )
        .limit(200)
        .with_for_update(skip_locked=True)
    )
    return list((await session.scalars(stmt)).all())

"""Reusable job templates, on demand or on a schedule."""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Brief, Job, Procedure, ProcedureRun, Task
from app.repositories import base as repo
from app.services import access, job_service, members, recurrence
from app.services.access import OrgContext


async def _manager(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> OrgContext:
    return await access.authorize_org(session, user_id, org_id, "manager")


async def _procedure(
    session: AsyncSession, ctx: OrgContext, procedure_id: uuid.UUID, level: str = "view"
) -> Procedure:
    return await access.authorize_row(
        session, ctx, Procedure, procedure_id, level, what="Procedure not found"
    )


async def _prepare(
    session: AsyncSession, ctx: OrgContext, data: dict[str, Any], now: datetime
) -> dict[str, Any]:
    await access.authorize_workspace(session, ctx, data["workspace_id"], "edit")
    people = [*data["assignee_ids"]]
    people += [t["assignee_id"] for t in data["tasks"] if t["assignee_id"]]
    await members.require_people(session, ctx, data["workspace_id"], people)
    for task in data["tasks"]:
        task["assignee_id"] = str(task["assignee_id"]) if task["assignee_id"] else None
    data["brief"] = data["brief"] or {}
    anchor = data.pop("start")
    data["anchor"] = anchor
    data["next_run_at"] = None
    if data["recurrence"]:
        if anchor is None:
            raise AppError(422, "start_required", "A recurring procedure needs a start")
        try:
            recurrence.zone(data["timezone"])
        except ValueError as exc:
            raise AppError(422, "unknown_timezone", "Unknown time zone") from exc
        # Nothing is created for the past: the schedule starts from now.
        data["next_run_at"] = recurrence.following(
            anchor, data["timezone"], data["recurrence"], now - timedelta(seconds=1)
        )
    return data


async def save_procedure(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    data: dict[str, Any],
    procedure_id: uuid.UUID | None = None,
    now: datetime | None = None,
) -> Procedure:
    ctx = await _manager(session, user_id, org_id)
    existing = await _procedure(session, ctx, procedure_id, "edit") if procedure_id else None
    data = await _prepare(session, ctx, data, now or datetime.now(UTC))
    if existing is None:
        return await repo.add(session, Procedure(org_id=org_id, created_by=user_id, **data))
    return await repo.update(session, existing, data)


async def list_procedures(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[Procedure]:
    ctx = await access.authorize_org(session, user_id, org_id, "viewer")
    levels = await access.workspace_levels(session, ctx)
    return await repo.list_in_org(
        session,
        Procedure,
        org_id,
        Procedure.workspace_id.in_(list(levels)),
        order_by=Procedure.name,
    )


async def delete_procedure(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, procedure_id: uuid.UUID
) -> None:
    ctx = await _manager(session, user_id, org_id)
    await repo.delete(session, await _procedure(session, ctx, procedure_id, "edit"))


def _offset(day: date, days: int | None) -> date | None:
    return None if days is None else day + timedelta(days=days)


async def instantiate(
    session: AsyncSession, ctx: OrgContext, procedure: Procedure, day: date
) -> Job:
    """A job (with tasks and brief) from the template, dated from `day`."""
    title = procedure.title_template.replace("{date}", day.isoformat())[:200]
    # People who have since left are dropped rather than failing the run.
    wanted = list(procedure.assignee_ids)
    wanted += [uuid.UUID(t["assignee_id"]) for t in procedure.tasks if t.get("assignee_id")]
    present = await members.who_can_see(session, ctx, procedure.workspace_id, wanted)
    job = await job_service.add_job(
        session,
        ctx,
        procedure.workspace_id,
        {
            "title": title,
            "description": procedure.description,
            "priority": procedure.priority,
            "due_date": _offset(day, procedure.due_offset_days),
        },
        [a for a in procedure.assignee_ids if a in present],
    )
    for index, task in enumerate(procedure.tasks):
        assignee = uuid.UUID(task["assignee_id"]) if task.get("assignee_id") else None
        session.add(
            Task(
                org_id=ctx.org_id,
                job_id=job.id,
                title=task["title"],
                assignee_id=assignee if assignee in present else None,
                due_date=_offset(day, task.get("due_offset_days")),
                position=index,
            )
        )
    if procedure.brief:
        session.add(Brief(org_id=ctx.org_id, job_id=job.id, content=procedure.brief))
    await session.flush()
    return job


async def run_now(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, procedure_id: uuid.UUID
) -> dict[str, Any]:
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    procedure = await _procedure(session, ctx, procedure_id, "edit")
    job = await instantiate(session, ctx, procedure, datetime.now(UTC).date())
    return (await job_service.view(session, org_id, [job]))[0]


async def record_run(
    session: AsyncSession, procedure: Procedure, occurrence: datetime, job: Job
) -> None:
    session.add(
        ProcedureRun(
            org_id=procedure.org_id,
            procedure_id=procedure.id,
            occurrence=occurrence,
            job_id=job.id,
        )
    )
    await session.flush()

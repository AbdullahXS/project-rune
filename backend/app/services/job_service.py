"""Jobs: the unit of production work. Status changes go through job_states."""

import uuid
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Job, JobPerson, Project
from app.repositories import base as repo
from app.repositories import production as production_repo
from app.services import access, job_states, members, project_service
from app.services.access import OrgContext
from app.services.activity_service import notify, record_activity
from app.services.pagination import decode_value_cursor, encode_value_cursor


async def _staff(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> OrgContext:
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    return ctx


async def job_for(
    session: AsyncSession,
    ctx: OrgContext,
    job_id: uuid.UUID,
    level: str = "view",
    *,
    for_update: bool = False,
) -> Job:
    access.require_staff(ctx)
    return await access.authorize_row(
        session, ctx, Job, job_id, level, what="Job not found", for_update=for_update
    )


async def _log(
    session: AsyncSession, job: Job, actor_id: uuid.UUID | None, verb: str, **meta: Any
) -> None:
    await record_activity(
        session,
        org_id=job.org_id,
        actor_id=actor_id,
        verb=verb,
        object_type="job",
        object_id=job.id,
        workspace_id=job.workspace_id,
        meta={"title": job.title, **meta},
    )


async def view(session: AsyncSession, org_id: uuid.UUID, jobs: list[Job]) -> list[dict[str, Any]]:
    """Jobs with their people and task progress."""
    ids = [j.id for j in jobs]
    people = await production_repo.people(session, org_id, ids)
    counts = await production_repo.task_counts(session, org_id, ids)
    out = []
    for job in jobs:
        row = {c.name: getattr(job, c.name) for c in Job.__table__.columns}
        mine = [p for p in people if p.job_id == job.id]
        row["assignee_ids"] = [p.user_id for p in mine if p.role == "assignee"]
        row["stakeholder_ids"] = [p.user_id for p in mine if p.role == "stakeholder"]
        row["tasks_total"], row["tasks_done"] = counts.get(job.id, (0, 0))
        out.append(row)
    return out


async def _linkable_project(
    session: AsyncSession, ctx: OrgContext, workspace_id: uuid.UUID, project_id: uuid.UUID
) -> None:
    project = await repo.get_in_org(session, Project, ctx.org_id, project_id)
    if project is None or project.workspace_id != workspace_id or project.deleted_at:
        raise access.not_found("Project not found")


async def set_people(
    session: AsyncSession,
    ctx: OrgContext,
    job: Job,
    role: str,
    user_ids: list[uuid.UUID],
) -> None:
    await members.require_people(session, ctx, job.workspace_id, user_ids)
    current = {
        p.user_id
        for p in await production_repo.people(session, job.org_id, [job.id])
        if p.role == role
    }
    wanted = set(user_ids)
    if gone := current - wanted:
        await production_repo.remove_people(session, job.id, role, gone)
    added = wanted - current
    for user_id in added:
        session.add(JobPerson(org_id=job.org_id, job_id=job.id, user_id=user_id, role=role))
    await session.flush()
    if role == "assignee" and added - {ctx.user_id}:
        await notify(
            session,
            user_ids=added - {ctx.user_id},
            org_id=job.org_id,
            kind="job.assigned",
            title=f"You were assigned to {job.title}",
            object_type="job",
            object_id=job.id,
        )


async def add_job(
    session: AsyncSession,
    ctx: OrgContext,
    workspace_id: uuid.UUID,
    values: dict[str, Any],
    assignee_ids: list[uuid.UUID] | None = None,
    stakeholder_ids: list[uuid.UUID] | None = None,
    *,
    position: float | None = None,
) -> Job:
    """Creation shared by the API, request acceptance and procedures. Caller authorises."""
    if position is None:
        position = datetime.now(UTC).timestamp()  # new cards go to the bottom of the board
    job = await repo.add(
        session,
        Job(
            org_id=ctx.org_id,
            workspace_id=workspace_id,
            created_by=ctx.user_id,
            position=position,
            **values,
        ),
    )
    await set_people(session, ctx, job, "assignee", assignee_ids or [])
    await set_people(session, ctx, job, "stakeholder", stakeholder_ids or [])
    await _log(session, job, ctx.user_id, "job.created")
    return job


async def create_job(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    data: dict[str, Any],
) -> dict[str, Any]:
    ctx = await _staff(session, user_id, org_id)
    workspace_id = data.pop("workspace_id")
    await access.authorize_workspace(session, ctx, workspace_id, "edit")
    if data.get("project_id"):
        await _linkable_project(session, ctx, workspace_id, data["project_id"])
    assignees, stakeholders = data.pop("assignee_ids"), data.pop("stakeholder_ids")
    job = await add_job(session, ctx, workspace_id, data, assignees, stakeholders)
    return (await view(session, org_id, [job]))[0]


async def get_job(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, job_id: uuid.UUID
) -> dict[str, Any]:
    ctx = await _staff(session, user_id, org_id)
    return (await view(session, org_id, [await job_for(session, ctx, job_id)]))[0]


async def list_jobs(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    *,
    workspace_id: uuid.UUID | None,
    sort: str,
    limit: int,
    cursor: str | None,
    **filters: Any,
) -> tuple[list[dict[str, Any]], str | None]:
    parse = {"created": datetime.fromisoformat, "board": float, "due": date.fromisoformat}[sort]
    after = decode_value_cursor(cursor, parse)
    ctx = await _staff(session, user_id, org_id)
    if workspace_id is not None:
        await access.authorize_workspace(session, ctx, workspace_id)
        ids = [workspace_id]
    else:
        ids = list(await access.workspace_levels(session, ctx))
    rows = await production_repo.list_jobs(
        session, org_id, ids, sort=sort, limit=limit + 1, after=after, **filters
    )
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        next_cursor = encode_value_cursor(rows[-1][1], rows[-1][0].id)
    return await view(session, org_id, [j for j, _ in rows]), next_cursor


def _stale(job: Job) -> AppError:
    return AppError(
        409,
        "version_conflict",
        "Someone else changed this job",
        {"current_version": job.version},
    )


async def _bump(session: AsyncSession, job: Job, values: dict[str, Any]) -> None:
    await repo.update(
        session,
        job,
        {**values, "version": job.version + 1, "updated_at": datetime.now(UTC)},
    )


async def update_job(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    values: dict[str, Any],
) -> dict[str, Any]:
    ctx = await _staff(session, user_id, org_id)
    job = await job_for(session, ctx, job_id, "edit", for_update=True)
    if values.pop("version") != job.version:
        raise _stale(job)
    if values.get("project_id"):
        await _linkable_project(session, ctx, job.workspace_id, values["project_id"])
    assignees = values.pop("assignee_ids", None)
    stakeholders = values.pop("stakeholder_ids", None)
    await _bump(session, job, values)
    if assignees is not None:
        await set_people(session, ctx, job, "assignee", assignees)
    if stakeholders is not None:
        await set_people(session, ctx, job, "stakeholder", stakeholders)
    await _log(session, job, user_id, "job.updated")
    return (await view(session, org_id, [job]))[0]


async def transition(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    to: str,
    version: int | None,
) -> dict[str, Any]:
    ctx = await _staff(session, user_id, org_id)
    job = await job_for(session, ctx, job_id, "edit", for_update=True)
    if version is not None and version != job.version:
        raise _stale(job)
    if not job_states.can_move(job.status, to):
        raise AppError(
            409,
            "illegal_transition",
            f"A job cannot go from {job.status} to {to}",
            {"from": job.status, "to": to, "allowed": sorted(job_states.MANUAL[job.status])},
        )
    previous = job.status
    await _bump(session, job, {"status": to})
    await _log(session, job, user_id, "job.moved", **{"from": previous, "to": to})
    return (await view(session, org_id, [job]))[0]


async def apply_event(
    session: AsyncSession,
    org_id: uuid.UUID,
    job_id: uuid.UUID | None,
    event: str,
    actor_id: uuid.UUID | None,
) -> None:
    """A review or delivery moved. The job follows when the state machine allows it."""
    if job_id is None:
        return
    job = await repo.get_in_org(session, Job, org_id, job_id, for_update=True)
    if job is None:
        return
    target = job_states.after_event(job.status, event)
    if target is None:
        return
    previous = job.status
    await _bump(session, job, {"status": target})
    await _log(session, job, actor_id, "job.moved", **{"from": previous, "to": target})


async def create_project_for_job(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    name: str | None,
    kind: str | None,
    max_bytes: int,
) -> dict[str, Any]:
    ctx = await _staff(session, user_id, org_id)
    job = await job_for(session, ctx, job_id, "edit", for_update=True)
    if job.project_id is not None:
        raise AppError(409, "project_exists", "This job already has a project")
    if kind is None:
        brief = await production_repo.brief_for(session, org_id, job_id=job.id)
        sized = any(
            d.get("width") and d.get("height")
            for d in (brief.content.get("deliverables", []) if brief else [])
        )
        kind = "graphic" if sized else "website"
    project = await project_service.create_org_project(
        session,
        user_id,
        org_id,
        job.workspace_id,
        name=name or job.title,
        kind=kind,
        folder=None,
        document=None,
        max_bytes=max_bytes,
    )
    await _bump(session, job, {"project_id": project.id})
    return (await view(session, org_id, [job]))[0]

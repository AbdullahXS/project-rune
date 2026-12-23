"""Checklists, job discussion with @mentions, and the workload overview."""

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Job, JobComment, Task
from app.repositories import base as repo
from app.repositories import production as production_repo
from app.services import access, job_states, members
from app.services.access import OrgContext
from app.services.activity_service import notify, record_activity
from app.services.job_service import job_for


async def _open_job(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    level: str,
) -> tuple[OrgContext, Job]:
    ctx = await access.authorize_org(session, user_id, org_id)
    return ctx, await job_for(session, ctx, job_id, level)


async def _child[T](
    session: AsyncSession, model: type[T], job: Job, row_id: uuid.UUID, what: str
) -> T:
    row = await repo.get_in_org(session, model, job.org_id, row_id, for_update=True)
    if row is None or row.job_id != job.id:  # type: ignore[attr-defined]
        raise access.not_found(what)
    return row


async def _assigned(session: AsyncSession, ctx: OrgContext, job: Job, task: Task) -> None:
    if task.assignee_id and task.assignee_id != ctx.user_id:
        await notify(
            session,
            user_ids=[task.assignee_id],
            org_id=job.org_id,
            kind="task.assigned",
            title=f"New task on {job.title}: {task.title}",
            object_type="job",
            object_id=job.id,
        )


async def list_tasks(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, job_id: uuid.UUID
) -> list[Task]:
    await _open_job(session, user_id, org_id, job_id, "view")
    return await repo.list_in_org(
        session, Task, org_id, Task.job_id == job_id, order_by=Task.position
    )


async def create_task(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    values: dict[str, Any],
) -> Task:
    ctx, job = await _open_job(session, user_id, org_id, job_id, "edit")
    if values.get("assignee_id"):
        await members.require_people(session, ctx, job.workspace_id, [values["assignee_id"]])
    task = await repo.add(session, Task(org_id=org_id, job_id=job.id, **values))
    await _assigned(session, ctx, job, task)
    return task


async def update_task(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    task_id: uuid.UUID,
    values: dict[str, Any],
) -> Task:
    ctx, job = await _open_job(session, user_id, org_id, job_id, "edit")
    task = await _child(session, Task, job, task_id, "Task not found")
    before = task.assignee_id
    if values.get("assignee_id"):
        await members.require_people(session, ctx, job.workspace_id, [values["assignee_id"]])
    done = values.pop("done", None)
    if done is not None:
        values["done_at"] = (task.done_at or datetime.now(UTC)) if done else None
    await repo.update(session, task, values)
    if task.assignee_id != before:
        await _assigned(session, ctx, job, task)
    return task


async def delete_task(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    task_id: uuid.UUID,
) -> None:
    _, job = await _open_job(session, user_id, org_id, job_id, "edit")
    await repo.delete(session, await _child(session, Task, job, task_id, "Task not found"))


# Discussion


async def list_comments(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, job_id: uuid.UUID
) -> list[JobComment]:
    await _open_job(session, user_id, org_id, job_id, "view")
    return await repo.list_in_org(session, JobComment, org_id, JobComment.job_id == job_id)


async def _mention(
    session: AsyncSession,
    ctx: OrgContext,
    job: Job,
    mentions: list[uuid.UUID],
    already: list[uuid.UUID],
) -> list[uuid.UUID]:
    """Only people who can see the workspace are kept and told."""
    visible = await members.who_can_see(session, ctx, job.workspace_id, mentions)
    new = visible - set(already) - {ctx.user_id}
    if new:
        await notify(
            session,
            user_ids=new,
            org_id=job.org_id,
            kind="mention",
            title=f"You were mentioned on {job.title}",
            object_type="job",
            object_id=job.id,
        )
    return [m for m in dict.fromkeys(mentions) if m in visible]


async def add_comment(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    body: str,
    mentions: list[uuid.UUID],
) -> JobComment:
    ctx, job = await _open_job(session, user_id, org_id, job_id, "comment")
    kept = await _mention(session, ctx, job, mentions, [])
    comment = await repo.add(
        session,
        JobComment(org_id=org_id, job_id=job.id, author_id=user_id, body=body, mentions=kept),
    )
    await record_activity(
        session,
        org_id=org_id,
        actor_id=user_id,
        verb="job.commented",
        object_type="job",
        object_id=job.id,
        workspace_id=job.workspace_id,
    )
    return comment


async def edit_comment(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: str,
    mentions: list[uuid.UUID],
) -> JobComment:
    ctx, job = await _open_job(session, user_id, org_id, job_id, "comment")
    comment = await _child(session, JobComment, job, comment_id, "Comment not found")
    if comment.author_id != user_id or comment.deleted_at:
        raise access.forbidden("You can only edit your own comments")
    kept = await _mention(session, ctx, job, mentions, comment.mentions)
    return await repo.update(
        session, comment, {"body": body, "mentions": kept, "edited_at": datetime.now(UTC)}
    )


async def delete_comment(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    comment_id: uuid.UUID,
) -> None:
    ctx, job = await _open_job(session, user_id, org_id, job_id, "comment")
    comment = await _child(session, JobComment, job, comment_id, "Comment not found")
    if comment.author_id != user_id and not ctx.at_least("manager"):
        raise access.forbidden("You can only delete your own comments")
    await repo.update(
        session, comment, {"body": "", "mentions": [], "deleted_at": datetime.now(UTC)}
    )


# Workload


def _week(day: date | None) -> date | None:
    return day - timedelta(days=day.weekday()) if day else None


async def workload(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, today: date | None = None
) -> list[dict[str, Any]]:
    """Open work per member, within the workspaces the caller can see."""
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    today = today or datetime.now(UTC).date()
    levels = await access.workspace_levels(session, ctx)
    jobs, tasks = await production_repo.open_assignments(
        session, org_id, list(levels), job_states.OPEN_STATUSES
    )
    out = []
    for membership, name in await production_repo.staff(session, org_id):
        weeks: dict[date | None, list[int]] = defaultdict(lambda: [0, 0])
        totals, overdue = [0, 0], [0, 0]
        for index, rows in enumerate((jobs, tasks)):
            for owner, due in rows:
                if owner == membership.user_id:
                    weeks[_week(due)][index] += 1
                    totals[index] += 1
                    overdue[index] += bool(due and due < today)
        out.append(
            {
                "user_id": membership.user_id,
                "display_name": name,
                "open_jobs": totals[0],
                "open_tasks": totals[1],
                "overdue_jobs": overdue[0],
                "overdue_tasks": overdue[1],
                "weeks": [
                    {"week": week, "jobs": counts[0], "tasks": counts[1]}
                    for week, counts in sorted(
                        weeks.items(), key=lambda kv: (kv[0] is None, kv[0] or today)
                    )
                ],
            }
        )
    return out

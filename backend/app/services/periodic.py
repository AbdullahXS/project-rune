"""Work that happens because time passed. Safe to run from several workers at once."""

from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.logging import get_logger
from app.models import Job, Procedure, Review
from app.repositories import orgs as org_repo
from app.repositories import platform as platform_repo
from app.repositories import play as play_repo
from app.repositories import production as production_repo
from app.repositories import rate as rate_repo
from app.repositories import review as review_repo
from app.services import (
    bin_service,
    blob_gc,
    client_view,
    delivery_licences,
    film_service,
    job_states,
    procedure_service,
    recurrence,
    security_events,
    sign_in_waits,
    takeout_service,
    upload_service,
    visitor_service,
)
from app.services.access import ROLE_RANK, OrgContext
from app.services.activity_service import notify
from app.storage import create_storage

DUE_SOON = timedelta(days=2)


async def _run_one_procedure(session: AsyncSession, now: datetime) -> bool:
    procedure = await production_repo.claim_due_procedure(session, now)
    if procedure is None:
        return False
    schedule = (procedure.anchor, procedure.timezone, procedure.recurrence)
    # Only the latest missed occurrence, however long the worker was away.
    occurrence = recurrence.latest(*schedule, now)
    procedure.next_run_at = recurrence.following(*schedule, now)
    context = await _creator_context(session, procedure)
    if (
        context is not None
        and occurrence is not None
        and not await production_repo.run_exists(session, procedure.id, occurrence)
    ):
        local_day = occurrence.astimezone(recurrence.zone(procedure.timezone)).date()
        # A template that fails must not stall every later schedule: skip this occurrence.
        try:
            async with session.begin_nested():
                job = await procedure_service.instantiate(session, context, procedure, local_day)
                await procedure_service.record_run(session, procedure, occurrence, job)
        except Exception as exc:
            get_logger().error(
                "procedure_failed", procedure_id=str(procedure.id), error_type=type(exc).__name__
            )
    return True


async def _creator_context(session: AsyncSession, procedure: Procedure) -> OrgContext | None:
    """Scheduled work acts for its author, and stops if they may no longer manage it."""
    org = await org_repo.get_org(session, procedure.org_id)
    membership = await org_repo.get_membership(session, procedure.org_id, procedure.created_by)
    workspace = await review_repo.workspace(session, procedure.workspace_id)
    if (
        org is None
        or workspace is None
        or workspace.archived_at is not None
        or membership is None
        or membership.status != "active"
        or ROLE_RANK[membership.role] < ROLE_RANK["manager"]
    ):
        return None
    return OrgContext(org, membership, procedure.created_by)


async def _remind(session: AsyncSession, now: datetime) -> None:
    until = (now + DUE_SOON).date()
    for job in await production_repo.jobs_due_soon(session, until, job_states.OPEN_STATUSES):
        job.due_soon_sent_for = job.due_date
        people = await production_repo.people(session, job.org_id, [job.id])
        await notify(
            session,
            user_ids=[p.user_id for p in people if p.role == "assignee"],
            org_id=job.org_id,
            kind="due_soon",
            title=f"Due {job.due_date}: {job.title}",
            object_type="job",
            object_id=job.id,
        )
    for task in await production_repo.tasks_due_soon(session, until):
        task.due_soon_sent_for = task.due_date
        job = await session.get(Job, task.job_id)
        if job is not None and job.status in job_states.OPEN_STATUSES:
            await notify(
                session,
                user_ids=[task.assignee_id],
                org_id=task.org_id,
                kind="due_soon",
                title=f"Task due {task.due_date}: {task.title}",
                object_type="job",
                object_id=job.id,
            )
    review: Review
    for review in await review_repo.open_due_soon(session, until):
        review.due_soon_sent_at = now
        waiting = await review_repo.undecided_members(session, review.id)
        await notify(
            session,
            user_ids=waiting,
            org_id=review.org_id,
            kind="due_soon",
            title=f"Review due {review.due_date}: {review.title}",
            object_type="review",
            object_id=review.id,
        )


async def tick(
    settings: Settings,
    factory: async_sessionmaker[AsyncSession],
    now: datetime | None = None,
) -> None:
    now = now or datetime.now(UTC)
    while True:
        async with factory() as session, session.begin():
            session.info["settings"] = settings
            if not await _run_one_procedure(session, now):
                break
    async with factory() as session, session.begin():
        session.info["settings"] = settings
        await _remind(session, now)
        await delivery_licences.remind(session, now)
        await blob_gc.schedule(settings, session, now)
        await bin_service.schedule(settings, session, now)
        await takeout_service.purge(session, create_storage(settings), now)
        await platform_repo.purge(session, now, now - timedelta(hours=24), now - timedelta(days=30))
        await rate_repo.purge(session, int(now.timestamp()) - 3600)
        await sign_in_waits.purge(session)
        await visitor_service.purge(session, now)
        await security_events.purge(settings, session, now)
        await upload_service.purge(session, now)
        await film_service.purge(session, now)
        await client_view.purge(session, now)
        await play_repo.purge(session, now)

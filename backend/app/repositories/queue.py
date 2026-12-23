import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import QueuedJob

LOCK_TIMEOUT = timedelta(minutes=5)  # a crashed worker's job becomes claimable again


async def insert_job(
    session: AsyncSession,
    job_id: uuid.UUID,
    kind: str,
    payload: dict[str, Any],
    run_at: datetime | None,
    max_attempts: int,
) -> None:
    values: dict[str, Any] = {
        "id": job_id,
        "kind": kind,
        "payload": payload,
        "max_attempts": max_attempts,
    }
    if run_at is not None:
        values["run_at"] = run_at
    await session.execute(insert(QueuedJob.__table__).values(**values))


async def claim(
    session: AsyncSession, *, only: frozenset[str] = frozenset(), skip: frozenset[str] = frozenset()
) -> QueuedJob | None:
    """Due-ness is judged by the database clock, which also stamped run_at."""
    now = await session.scalar(select(func.clock_timestamp()))
    kinds = [QueuedJob.kind.in_(only)] if only else []
    kinds += [QueuedJob.kind.not_in(skip)] if skip else []
    job = await session.scalar(
        select(QueuedJob)
        .where(
            *kinds,
            QueuedJob.done_at.is_(None),
            QueuedJob.failed_at.is_(None),
            QueuedJob.run_at <= now,
            or_(QueuedJob.locked_at.is_(None), QueuedJob.locked_at < now - LOCK_TIMEOUT),
        )
        .order_by(QueuedJob.run_at, QueuedJob.created_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if job is not None:
        job.locked_at = now
        job.attempts += 1
        await session.flush()
    return job


async def mark_done(session: AsyncSession, job_id: uuid.UUID, now: datetime) -> None:
    # The payload is dropped: nothing sensitive outlives the work.
    await session.execute(
        update(QueuedJob).where(QueuedJob.id == job_id).values(done_at=now, payload={})
    )


async def mark_failed(session: AsyncSession, job_id: uuid.UUID, now: datetime, error: str) -> None:
    await session.execute(
        update(QueuedJob)
        .where(QueuedJob.id == job_id)
        .values(failed_at=now, last_error=error, payload={})
    )


async def reschedule(
    session: AsyncSession, job_id: uuid.UUID, run_at: datetime, error: str
) -> None:
    await session.execute(
        update(QueuedJob)
        .where(QueuedJob.id == job_id)
        .values(run_at=run_at, locked_at=None, last_error=error)
    )


async def queued_since(session: AsyncSession, kind: str, since: datetime) -> bool:
    found = await session.scalar(
        select(QueuedJob.id).where(QueuedJob.kind == kind, QueuedJob.created_at >= since).limit(1)
    )
    return found is not None


async def depth(session: AsyncSession) -> tuple[int, int]:
    """(jobs waiting or running, jobs given up on)."""
    stmt = select(
        func.count().filter(QueuedJob.done_at.is_(None), QueuedJob.failed_at.is_(None)),
        func.count().filter(QueuedJob.failed_at.is_not(None)),
    )
    waiting, failed = (await session.execute(stmt)).one()
    return waiting, failed

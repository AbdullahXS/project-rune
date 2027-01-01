import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import QueuedJob

# A crashed worker's job becomes claimable again. One that lives renews its lock (`renew`).
LOCK_TIMEOUT = timedelta(minutes=5)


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
    """Due-ness is judged by the database clock, which also stamped run_at. A job whose attempts are
    used up comes back marked as failed: its last worker never said how it ended."""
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
        if job.attempts >= job.max_attempts:
            job.failed_at, job.last_error, job.payload = now, "WorkerStopped", {}
        else:
            job.locked_at = now
            job.attempts += 1
        await session.flush()
    return job


def _held(job_id: uuid.UUID, attempt: int):
    """Every claim counts one attempt more, so the number says whose the job is now."""
    return (
        QueuedJob.id == job_id,
        QueuedJob.attempts == attempt,
        QueuedJob.done_at.is_(None),
        QueuedJob.failed_at.is_(None),
    )


async def _set(session: AsyncSession, job_id: uuid.UUID, attempt: int, **values: Any) -> bool:
    """False: another worker has the job, and nothing was changed."""
    stmt = update(QueuedJob).where(*_held(job_id, attempt)).values(**values)
    return bool((await session.execute(stmt)).rowcount)


async def renew(session: AsyncSession, job_id: uuid.UUID, attempt: int) -> bool:
    return await _set(session, job_id, attempt, locked_at=func.clock_timestamp())


async def mark_done(session: AsyncSession, job_id: uuid.UUID, attempt: int, now: datetime) -> bool:
    # The payload is dropped: nothing sensitive outlives the work.
    return await _set(session, job_id, attempt, done_at=now, payload={})


async def mark_failed(
    session: AsyncSession, job_id: uuid.UUID, attempt: int, now: datetime, error: str
) -> bool:
    return await _set(session, job_id, attempt, failed_at=now, last_error=error, payload={})


async def reschedule(
    session: AsyncSession, job_id: uuid.UUID, attempt: int, run_at: datetime, error: str
) -> bool:
    return await _set(session, job_id, attempt, run_at=run_at, locked_at=None, last_error=error)


async def queued_since(session: AsyncSession, kind: str, since: datetime) -> bool:
    found = await session.scalar(
        select(QueuedJob.id).where(QueuedJob.kind == kind, QueuedJob.created_at >= since).limit(1)
    )
    return found is not None


async def depth(session: AsyncSession) -> tuple[int, int, int]:
    """(jobs waiting or running, jobs given up on, seconds the oldest untouched one is overdue)."""
    now = func.clock_timestamp()
    untouched = or_(QueuedJob.locked_at.is_(None), QueuedJob.locked_at < now - LOCK_TIMEOUT)
    stmt = select(
        func.count().filter(QueuedJob.done_at.is_(None), QueuedJob.failed_at.is_(None)),
        func.count().filter(QueuedJob.failed_at.is_not(None)),
        func.extract(
            "epoch",
            now
            - func.min(QueuedJob.run_at).filter(
                QueuedJob.done_at.is_(None), QueuedJob.failed_at.is_(None), untouched
            ),
        ),
    )
    waiting, failed, overdue = (await session.execute(stmt)).one()
    return waiting, failed, max(0, int(overdue or 0))

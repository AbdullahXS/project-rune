"""Durable queue on Postgres (ADR-0007/0016): SKIP LOCKED, retries with backoff.

Delivery is at-least-once, so every handler must be idempotent.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.error_reports import ErrorReports
from app.core.logging import get_logger
from app.repositories import queue as queue_repo


@dataclass(frozen=True)
class JobContext:
    settings: Settings
    session_factory: async_sessionmaker[AsyncSession]
    job_id: uuid.UUID


Handler = Callable[[JobContext, dict[str, Any]], Awaitable[None]]
HANDLERS: dict[str, Handler] = {}


# Work that waits on addresses other people chose. It has its own lane, so a slow one can
# delay only its own kind, never mail or anything else.
OUTBOUND = frozenset({"webhook.send", "integration.notify", "integration.export", "push.send"})


@dataclass(frozen=True)
class Lane:
    workers: int
    only: frozenset[str] = frozenset()
    skip: frozenset[str] = frozenset()


LANES = (Lane(workers=2, skip=OUTBOUND), Lane(workers=4, only=OUTBOUND))


def handler(kind: str) -> Callable[[Handler], Handler]:
    def register(fn: Handler) -> Handler:
        HANDLERS[kind] = fn
        return fn

    return register


async def enqueue(
    session: AsyncSession,
    kind: str,
    payload: dict[str, Any],
    *,
    run_at: datetime | None = None,
    max_attempts: int = 8,
) -> uuid.UUID:
    """Part of the caller's transaction: the job exists only if the change commits."""
    job_id = uuid.uuid4()
    await queue_repo.insert_job(session, job_id, kind, payload, run_at, max_attempts)
    return job_id


def backoff(attempts: int) -> timedelta:
    return timedelta(seconds=min(3600, 5 * 2**attempts))


# No work takes this long. Without an end, one that hangs would renew its lock for ever.
MOST = timedelta(hours=2)


class WorkerStopped(Exception):
    """The worker of the last attempt ended without a word: killed, out of memory, switched off."""


async def _hold(
    factory: async_sessionmaker[AsyncSession],
    job_id: uuid.UUID,
    attempt: int,
    work: asyncio.Future[None],
) -> None:
    """Renews the lock while the work runs, and stops the work if another worker has the job."""
    while True:
        await asyncio.sleep(queue_repo.LOCK_TIMEOUT.total_seconds() / 5)
        try:
            async with factory() as session, session.begin():
                held = await queue_repo.renew(session, job_id, attempt)
        except Exception as exc:  # database briefly unavailable: the next try may be in time
            get_logger().warning("job_lock", job_id=str(job_id), error_type=type(exc).__name__)
            continue
        if not held:
            work.cancel()
            return


async def _run(fn: Handler, ctx: JobContext, payload: dict[str, Any], attempt: int) -> bool:
    """False: the job was lost to another worker on the way."""
    work = asyncio.ensure_future(fn(ctx, payload))
    hold = asyncio.create_task(_hold(ctx.session_factory, ctx.job_id, attempt, work))
    try:
        async with asyncio.timeout(MOST.total_seconds()):
            await work
    except asyncio.CancelledError:
        if hold.done():  # it ends by itself only when the lock is lost
            return False
        raise
    finally:
        hold.cancel()
    return True


async def run_one(
    settings: Settings,
    factory: async_sessionmaker[AsyncSession],
    lane: Lane | None = None,
    errors: ErrorReports | None = None,
) -> bool:
    """Claim and run one due job. Returns False when there is nothing to do."""
    async with factory() as session, session.begin():
        lane = lane or Lane(workers=1)
        job = await queue_repo.claim(session, only=lane.only, skip=lane.skip)
        if job is None:
            return False
        if job.failed_at is not None:
            get_logger().warning(
                "job_failed", job_id=str(job.id), kind=job.kind, error_type=job.last_error
            )
            if errors is not None:
                errors.tell(WorkerStopped(), f"job {job.kind}")
            return True
        job_id, kind, payload = job.id, job.kind, dict(job.payload)
        attempts, max_attempts = job.attempts, job.max_attempts
    error: str | None = None
    held = True
    try:
        fn = HANDLERS.get(kind)
        if fn is None:
            raise LookupError(f"no handler for job kind {kind!r}")
        held = await _run(fn, JobContext(settings, factory, job_id), payload, attempts)
    except Exception as exc:
        # Type only: exception messages from SMTP and friends can carry addresses.
        error = type(exc).__name__
        get_logger().warning("job_failed", job_id=str(job_id), kind=kind, error_type=error)
        if errors is not None and attempts >= max_attempts:
            errors.tell(exc, f"job {kind}")
    async with factory() as session, session.begin():
        now = datetime.now(UTC)
        if not held:
            pass
        elif error is None:
            held = await queue_repo.mark_done(session, job_id, attempts, now)
        elif attempts >= max_attempts:
            held = await queue_repo.mark_failed(session, job_id, attempts, now, error)
        else:
            held = await queue_repo.reschedule(
                session, job_id, attempts, now + backoff(attempts), error
            )
    if not held:  # what the other worker says about it counts
        get_logger().warning("job_lost", job_id=str(job_id), kind=kind)
    return True


async def drain(settings: Settings, factory: async_sessionmaker[AsyncSession]) -> int:
    """Run everything that is due, the lanes side by side."""

    async def one_lane(lane: Lane) -> int:
        done = 0
        while await run_one(settings, factory, lane):
            done += 1
        return done

    count = 0
    # Again while anything ran: a job in one lane may have queued work for another.
    while ran := sum(await asyncio.gather(*(one_lane(lane) for lane in LANES))):
        count += ran
    return count

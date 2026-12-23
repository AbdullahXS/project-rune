"""Durable queue on Postgres (ADR-0007/0016): SKIP LOCKED, retries with backoff.

Delivery is at-least-once, so every handler must be idempotent.
"""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.logging import get_logger
from app.repositories import queue as queue_repo


@dataclass(frozen=True)
class JobContext:
    settings: Settings
    session_factory: async_sessionmaker[AsyncSession]
    job_id: uuid.UUID


Handler = Callable[[JobContext, dict[str, Any]], Awaitable[None]]
HANDLERS: dict[str, Handler] = {}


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


async def run_one(settings: Settings, factory: async_sessionmaker[AsyncSession]) -> bool:
    """Claim and run one due job. Returns False when there is nothing to do."""
    async with factory() as session, session.begin():
        job = await queue_repo.claim(session, datetime.now(UTC))
        if job is None:
            return False
        job_id, kind, payload = job.id, job.kind, dict(job.payload)
        attempts, max_attempts = job.attempts, job.max_attempts
    error: str | None = None
    try:
        fn = HANDLERS.get(kind)
        if fn is None:
            raise LookupError(f"no handler for job kind {kind!r}")
        await fn(JobContext(settings, factory, job_id), payload)
    except Exception as exc:
        # Type only: exception messages from SMTP and friends can carry addresses.
        error = type(exc).__name__
        get_logger().warning("job_failed", job_id=str(job_id), kind=kind, error_type=error)
    async with factory() as session, session.begin():
        now = datetime.now(UTC)
        if error is None:
            await queue_repo.mark_done(session, job_id, now)
        elif attempts >= max_attempts:
            await queue_repo.mark_failed(session, job_id, now, error)
        else:
            await queue_repo.reschedule(session, job_id, now + backoff(attempts), error)
    return True


async def drain(settings: Settings, factory: async_sessionmaker[AsyncSession]) -> int:
    count = 0
    while await run_one(settings, factory):
        count += 1
    return count

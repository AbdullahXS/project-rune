"""Queue worker: `uv run python -m app.worker` (`--once` drains what is due, then exits;
`--gc [--dry-run]` removes unreferenced files once and reports the totals)."""

import asyncio
import contextlib
import sys
from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import app.email.jobs
import app.services.account_jobs
import app.services.delivery_archive
import app.services.integration_service
import app.services.push_service
import app.services.webhook_service  # noqa: F401  (registers handlers)
from app.core.config import Settings, get_settings
from app.core.error_reports import ErrorReports
from app.core.logging import configure_logging, get_logger
from app.db.session import create_engine, create_session_factory
from app.services import blob_gc, periodic, queue
from app.storage import create_storage

POLL_SECONDS = 2.0
TICK_SECONDS = 30.0


async def _schedule(
    settings: Settings, factory: async_sessionmaker[AsyncSession], errors: ErrorReports
) -> None:
    while True:
        try:
            await periodic.tick(settings, factory)
        except Exception as exc:  # database briefly unavailable: keep going
            get_logger().error("worker_error", error_type=type(exc).__name__)
            errors.tell(exc, "worker schedule")
        await asyncio.sleep(TICK_SECONDS)


async def _consume(
    settings: Settings,
    factory: async_sessionmaker[AsyncSession],
    lane: queue.Lane,
    errors: ErrorReports,
) -> None:
    while True:
        try:
            if await queue.run_one(settings, factory, lane, errors):
                continue
        except Exception as exc:
            get_logger().error("worker_error", error_type=type(exc).__name__)
            errors.tell(exc, "worker")
        await asyncio.sleep(POLL_SECONDS)


async def run_forever(settings: Settings, factory: async_sessionmaker[AsyncSession]) -> None:
    errors = ErrorReports(settings.error_report_dsn)
    async with asyncio.TaskGroup() as group:
        group.create_task(_schedule(settings, factory, errors))
        for lane in queue.LANES:
            for _ in range(lane.workers):
                group.create_task(_consume(settings, factory, lane, errors))


async def _collect(settings: Settings, factory, dry_run: bool) -> None:
    await blob_gc.collect(
        create_storage(settings),
        factory,
        timedelta(hours=settings.blob_gc_grace_hours),
        dry_run=dry_run,
    )


async def _main(once: bool, gc: bool = False, dry_run: bool = False) -> None:
    settings = get_settings()
    configure_logging(settings.app_env)
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        if gc:
            await _collect(settings, factory, dry_run)
        elif once:
            await periodic.tick(settings, factory)
            await queue.drain(settings, factory)
        else:
            await run_forever(settings, factory)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(_main("--once" in sys.argv, "--gc" in sys.argv, "--dry-run" in sys.argv))

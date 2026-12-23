"""Queue worker: `uv run python -m app.worker` (`--once` drains what is due, then exits)."""

import asyncio
import contextlib
import sys
import time

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import app.email.jobs
import app.services.account_jobs
import app.services.delivery_archive  # noqa: F401  (registers handlers)
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging, get_logger
from app.db.session import create_engine, create_session_factory
from app.services import periodic, queue

POLL_SECONDS = 2.0
TICK_SECONDS = 30.0


async def run_forever(settings: Settings, factory: async_sessionmaker[AsyncSession]) -> None:
    next_tick = 0.0
    while True:
        try:
            if time.monotonic() >= next_tick:
                next_tick = time.monotonic() + TICK_SECONDS
                await periodic.tick(settings, factory)
            if await queue.run_one(settings, factory):
                continue
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # database briefly unavailable: keep going
            get_logger().error("worker_error", error_type=type(exc).__name__)
        await asyncio.sleep(POLL_SECONDS)


async def _main(once: bool) -> None:
    settings = get_settings()
    configure_logging(settings.app_env)
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        if once:
            await periodic.tick(settings, factory)
            await queue.drain(settings, factory)
        else:
            await run_forever(settings, factory)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(_main("--once" in sys.argv))

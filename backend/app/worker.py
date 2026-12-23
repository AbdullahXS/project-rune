"""Queue worker: `uv run python -m app.worker` (`--once` drains what is due, then exits)."""

import asyncio
import contextlib
import sys

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import app.email.jobs
import app.services.account_jobs  # noqa: F401
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging, get_logger
from app.db.session import create_engine, create_session_factory
from app.services import queue

POLL_SECONDS = 2.0


async def run_forever(settings: Settings, factory: async_sessionmaker[AsyncSession]) -> None:
    while True:
        try:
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
            await queue.drain(settings, factory)
        else:
            await run_forever(settings, factory)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(_main("--once" in sys.argv))

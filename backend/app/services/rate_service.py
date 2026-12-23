"""Rate limiting. Postgres-backed when several API processes must share the counts."""

from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import Settings
from app.core.logging import get_logger
from app.core.rate_limit import SlidingWindowLimiter
from app.repositories import rate as rate_repo


async def check(
    settings: Settings,
    engine: AsyncEngine,
    memory: SlidingWindowLimiter,
    key: str,
    limit: int,
) -> tuple[bool, int, int]:
    """(allowed, remaining, reset_seconds)."""
    if settings.shared_rate_limits:
        try:
            return await rate_repo.hit(engine, key, limit)
        except Exception as exc:  # fall back to this process's own counts, never fail open
            get_logger().error("rate_limit_store_failed", error_type=type(exc).__name__)
    allowed, retry = memory.hit(key, limit)
    return allowed, memory.remaining(key, limit), retry or 60

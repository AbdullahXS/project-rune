"""Request counters shared by every API process. One short transaction per check."""

import time

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

WINDOW = 60

_HIT = text(
    "INSERT INTO rate_windows (key, window_start, hits) VALUES (:key, :window, 1) "
    "ON CONFLICT (key, window_start) DO UPDATE SET hits = rate_windows.hits + 1 "
    "RETURNING hits, (SELECT hits FROM rate_windows p "
    "WHERE p.key = :key AND p.window_start = :previous)"
)


async def hit(engine: AsyncEngine, key: str, limit: int) -> tuple[bool, int, int]:
    """(allowed, remaining, seconds until the window turns). Sliding estimate of one minute."""
    now = time.time()
    window = int(now // WINDOW) * WINDOW
    async with engine.begin() as conn:
        # Losing a counter in a crash is harmless; do not wait for the disk.
        await conn.execute(text("SET LOCAL synchronous_commit = off"))
        values = {"key": key[:200], "window": window, "previous": window - WINDOW}
        hits, previous = (await conn.execute(_HIT, values)).one()
    estimate = hits + (previous or 0) * (1 - (now - window) / WINDOW)
    reset = max(1, int(window + WINDOW - now) + 1)
    return estimate <= limit, max(0, int(limit - estimate)), reset


async def purge(session, older_than: int) -> None:
    await session.execute(
        text("DELETE FROM rate_windows WHERE window_start < :cut"), {"cut": older_than}
    )

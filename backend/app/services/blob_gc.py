"""Removing files nothing refers to, after a grace period. Also the organisation storage total.

Safety: the blob row is locked and re-checked before anything is removed, and the stored object
is deleted before the row's deletion commits, so an upload of the same bytes waits for the lock,
finds no row and writes the object again (see `asset_service.store_blob`).
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.logging import get_logger
from app.repositories import blob_gc as gc_repo
from app.repositories import queue as queue_repo
from app.services import access, queue
from app.storage import Storage, create_storage

COLLECT = "storage.gc"
EVERY = timedelta(hours=24)
BATCH = 500


async def collect(
    storage: Storage,
    factory: async_sessionmaker[AsyncSession],
    grace: timedelta,
    *,
    dry_run: bool = False,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Returns {"blobs", "bytes", "dry_run"}. One transaction per blob."""
    cutoff = (now or datetime.now(UTC)) - grace
    removed, freed, after = 0, 0, None
    while True:
        async with factory() as session:
            batch = await gc_repo.candidates(session, cutoff, after, BATCH)
        if not batch:
            break
        after = batch[-1]
        for blob_id in batch:
            async with factory() as session, session.begin():
                blob = await gc_repo.lock_if_still_old(session, blob_id, cutoff)
                if blob is None or not await gc_repo.is_unreferenced(session, blob, cutoff):
                    continue
                removed, freed = removed + 1, freed + blob.bytes
                if dry_run:
                    continue
                await gc_repo.delete_blob(session, blob.id)
                for key in (blob.storage_key, blob.thumb_key):
                    if key:
                        await storage.delete(key)
    result = {"blobs": removed, "bytes": freed, "dry_run": dry_run}
    get_logger().info("storage_gc", **result)
    return result


@queue.handler(COLLECT)
async def collect_job(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    await collect(
        create_storage(ctx.settings),
        ctx.session_factory,
        timedelta(hours=ctx.settings.blob_gc_grace_hours),
        dry_run=bool(payload.get("dry_run")),
    )


async def schedule(settings: Settings, session: AsyncSession, now: datetime) -> None:
    """Queue a collection once a day. Two workers racing only queue a harmless extra run."""
    if settings.blob_gc_enabled and not await queue_repo.queued_since(
        session, COLLECT, now - EVERY
    ):
        await queue.enqueue(session, COLLECT, {})


async def storage_usage(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> dict[str, int]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    total, files = await gc_repo.org_usage(session, org_id)
    return {"bytes": total, "files": files}

import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Upload


async def open_ones(
    session: AsyncSession, org_id: uuid.UUID, user_id: uuid.UUID, now: datetime
) -> tuple[int, int]:
    """(how many, bytes) somebody has under way."""
    stmt = select(func.count(), func.coalesce(func.sum(Upload.bytes), 0)).where(
        Upload.org_id == org_id, Upload.user_id == user_id, Upload.expires_at > now
    )
    count, total = (await session.execute(stmt)).one()
    return int(count), int(total)


async def mine(
    session: AsyncSession,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    upload_id: uuid.UUID,
    now: datetime,
    *,
    for_update: bool = False,
) -> Upload | None:
    stmt = select(Upload).where(
        Upload.id == upload_id,
        Upload.org_id == org_id,
        Upload.user_id == user_id,
        Upload.expires_at > now,
    )
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return await session.scalar(stmt)


async def expired(session: AsyncSession, now: datetime, limit: int = 100) -> list[Upload]:
    stmt = select(Upload).where(Upload.expires_at <= now).limit(limit)
    return list((await session.scalars(stmt.with_for_update(skip_locked=True))).all())

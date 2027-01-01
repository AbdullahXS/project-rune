"""Browsers that show notices while Rune is closed."""

import uuid

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, PushDevice


async def keep(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    endpoint: str,
    p256dh: str,
    auth: str,
) -> None:
    """The same browser again replaces what was known of it, whoever used it before."""
    values = {
        "user_id": user_id,
        "session_id": session_id,
        "p256dh": p256dh,
        "auth": auth,
        "created_at": func.now(),
    }
    stmt = insert(PushDevice).values(id=uuid.uuid4(), endpoint=endpoint, **values)
    await session.execute(stmt.on_conflict_do_update(index_elements=["endpoint"], set_=values))


async def keep_newest(session: AsyncSession, user_id: uuid.UUID, most: int) -> None:
    newest = (
        select(PushDevice.id)
        .where(PushDevice.user_id == user_id)
        .order_by(PushDevice.created_at.desc(), PushDevice.id)
        .limit(most)
    )
    await session.execute(
        delete(PushDevice).where(PushDevice.user_id == user_id, PushDevice.id.not_in(newest))
    )


async def forget(session: AsyncSession, user_id: uuid.UUID, endpoint: str) -> None:
    await session.execute(
        delete(PushDevice).where(PushDevice.user_id == user_id, PushDevice.endpoint == endpoint)
    )


async def pairs(
    session: AsyncSession, notifications: list[uuid.UUID]
) -> list[tuple[uuid.UUID, uuid.UUID]]:
    """(notice, browser) for every browser of the people these notices are for."""
    stmt = (
        select(Notification.id, PushDevice.id)
        .join(PushDevice, PushDevice.user_id == Notification.user_id)
        .where(Notification.id.in_(notifications))
    )
    return [(n, d) for n, d in (await session.execute(stmt)).all()]

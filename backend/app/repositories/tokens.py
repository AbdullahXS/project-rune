import uuid
from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import PushDevice, RefreshToken


async def add(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    token_hash: str,
    family_id: uuid.UUID,
    expires_at: datetime,
    user_agent: str | None,
    sso_org_id: uuid.UUID | None = None,
    token_id: uuid.UUID | None = None,
) -> RefreshToken:
    row = RefreshToken(
        id=token_id or uuid.uuid4(),
        user_id=user_id,
        token_hash=token_hash,
        family_id=family_id,
        expires_at=expires_at,
        user_agent=(user_agent or "")[:300] or None,
        sso_org_id=sso_org_id,
    )
    session.add(row)
    await session.flush()
    return row


async def get_by_hash_for_update(session: AsyncSession, token_hash: str) -> RefreshToken | None:
    """Row lock serialises concurrent refreshes of the same token (rotation race)."""
    return await session.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == token_hash).with_for_update()
    )


async def family_of(session: AsyncSession, token_hash: str) -> uuid.UUID | None:
    return await session.scalar(
        select(RefreshToken.family_id).where(RefreshToken.token_hash == token_hash)
    )


async def late_uses(session: AsyncSession, family_id: uuid.UUID, since: datetime) -> int:
    stmt = select(func.coalesce(func.sum(RefreshToken.late_uses), 0)).where(
        RefreshToken.family_id == family_id, RefreshToken.revoked_at > since
    )
    return await session.scalar(stmt) or 0


async def revoke_family(session: AsyncSession, family_id: uuid.UUID, now: datetime) -> None:
    """Notices with Rune closed end with the session, here and in `revoke_user`."""
    await session.execute(delete(PushDevice).where(PushDevice.session_id == family_id))
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )


def _live(now: datetime):
    return (RefreshToken.revoked_at.is_(None), RefreshToken.expires_at > now)


async def live_token(
    session: AsyncSession, user_id: uuid.UUID, family_id: uuid.UUID, now: datetime
) -> RefreshToken | None:
    stmt = select(RefreshToken).where(
        RefreshToken.family_id == family_id, RefreshToken.user_id == user_id, *_live(now)
    )
    return await session.scalar(stmt.limit(1))


async def list_sessions(session: AsyncSession, user_id: uuid.UUID, now: datetime) -> list:
    """One row per live family: (family_id, user_agent, created_at, last_used_at)."""
    started = (
        select(RefreshToken.family_id, func.min(RefreshToken.created_at).label("created_at"))
        .where(RefreshToken.user_id == user_id)
        .group_by(RefreshToken.family_id)
        .subquery()
    )
    stmt = (
        select(
            RefreshToken.family_id,
            RefreshToken.user_agent,
            started.c.created_at,
            RefreshToken.created_at.label("last_used_at"),
        )
        .join(started, started.c.family_id == RefreshToken.family_id)
        .where(RefreshToken.user_id == user_id, *_live(now))
        .order_by(RefreshToken.created_at.desc())
    )
    return list((await session.execute(stmt)).all())


async def revoke_user(
    session: AsyncSession, user_id: uuid.UUID, now: datetime, keep: uuid.UUID | None = None
) -> None:
    stmt = update(RefreshToken).where(
        RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None)
    )
    notices = delete(PushDevice).where(PushDevice.user_id == user_id)
    if keep is not None:
        stmt = stmt.where(RefreshToken.family_id != keep)
        notices = notices.where(PushDevice.session_id != keep)
    await session.execute(stmt.values(revoked_at=now))
    await session.execute(notices)


async def delete_for_user(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(delete(RefreshToken).where(RefreshToken.user_id == user_id))

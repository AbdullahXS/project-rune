import uuid
from datetime import datetime

from sqlalchemy import delete, func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SecurityLog, SignIn, User


async def page(
    session: AsyncSession,
    org_id: uuid.UUID,
    kinds: list[str],
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[SecurityLog]:
    stmt = select(SecurityLog).where(SecurityLog.org_id == org_id)
    if kinds:
        stmt = stmt.where(SecurityLog.kind.in_(kinds))
    if after:
        stmt = stmt.where(tuple_(SecurityLog.created_at, SecurityLog.id) < tuple_(*after))
    stmt = stmt.order_by(SecurityLog.created_at.desc(), SecurityLog.id.desc())
    return list((await session.scalars(stmt.limit(limit))).all())


async def sign_ins(session: AsyncSession, user_id: uuid.UUID, limit: int) -> list[SignIn]:
    stmt = select(SignIn).where(SignIn.user_id == user_id)
    stmt = stmt.order_by(SignIn.created_at.desc(), SignIn.id.desc()).limit(limit)
    return list((await session.scalars(stmt)).all())


async def failures_since(session: AsyncSession, user_id: uuid.UUID, since: datetime) -> int:
    return await session.scalar(
        select(func.count())
        .select_from(SignIn)
        .where(SignIn.user_id == user_id, SignIn.ok.is_(False), SignIn.created_at >= since)
    )


async def anybody(session: AsyncSession) -> bool:
    """Is there an account on this server at all?"""
    return bool(await session.scalar(select(User.id).where(User.deleted_at.is_(None)).limit(1)))


async def purge(session: AsyncSession, log_before: datetime, sign_ins_before: datetime) -> None:
    await session.execute(delete(SecurityLog).where(SecurityLog.created_at < log_before))
    await session.execute(delete(SignIn).where(SignIn.created_at < sign_ins_before))

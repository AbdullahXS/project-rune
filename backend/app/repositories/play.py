"""Tickets for playing a film."""

from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import PlayTicket


async def by_hash(session: AsyncSession, token_hash: str, now: datetime) -> PlayTicket | None:
    return await session.scalar(
        select(PlayTicket).where(PlayTicket.token_hash == token_hash, PlayTicket.expires_at > now)
    )


async def purge(session: AsyncSession, now: datetime) -> None:
    await session.execute(delete(PlayTicket).where(PlayTicket.expires_at <= now))

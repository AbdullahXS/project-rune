from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession


async def notify(session: AsyncSession, channel: str, payload: str) -> None:
    """Postgres delivers it to listeners when, and only when, the transaction commits."""
    await session.execute(select(func.pg_notify(channel, payload)))

from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)


def create_engine(database_url: str) -> AsyncEngine:
    # hide_parameters: statement values never appear in errors or logs.
    return create_async_engine(database_url, pool_pre_ping=True, hide_parameters=True)


def create_rate_engine(database_url: str) -> AsyncEngine:
    """Rate counters only. A request checks them while it may hold a connection from the main
    pool; sharing that pool could leave every request waiting on every other."""
    return create_async_engine(
        database_url,
        pool_size=3,
        max_overflow=2,
        pool_timeout=1,  # then count in this process instead
        pool_pre_ping=True,
        hide_parameters=True,
    )


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


async def session_scope(factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    """One session (and transaction) per request: commit on success, rollback on error."""
    async with factory() as session:
        try:
            yield session
            await session.commit()
        except BaseException:
            await session.rollback()
            raise

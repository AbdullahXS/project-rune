import uuid
from datetime import timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Presence, User


async def purge(session: AsyncSession, project_id: uuid.UUID, ttl: timedelta) -> None:
    """By the database's clock, which also wrote the times."""
    stale = Presence.seen_at < func.clock_timestamp() - ttl
    await session.execute(delete(Presence).where(Presence.project_id == project_id, stale))


async def find(
    session: AsyncSession, project_id: uuid.UUID, user_id: uuid.UUID, tab_id: str
) -> Presence | None:
    return await session.scalar(
        select(Presence).where(
            Presence.project_id == project_id,
            Presence.user_id == user_id,
            Presence.tab_id == tab_id,
        )
    )


async def upsert(session: AsyncSession, **values: object) -> None:
    statement = insert(Presence).values(**values)
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=["project_id", "user_id", "tab_id"],
            set_={
                "page_id": statement.excluded.page_id,
                "selected": statement.excluded.selected,
                "can_edit": statement.excluded.can_edit,
                "seen_at": func.clock_timestamp(),
            },
        )
    )


async def others(
    session: AsyncSession, project_id: uuid.UUID, user_id: uuid.UUID
) -> list[tuple[Presence, str]]:
    stmt = (
        select(Presence, User.display_name)
        .join(User, User.id == Presence.user_id)
        .where(Presence.project_id == project_id, Presence.user_id != user_id)
        .order_by(User.display_name, Presence.user_id, Presence.seen_at.desc())
    )
    return [(p, name) for p, name in (await session.execute(stmt)).all()]


async def remove(
    session: AsyncSession, project_id: uuid.UUID, user_id: uuid.UUID, tab_id: str
) -> bool:
    result = await session.execute(
        delete(Presence).where(
            Presence.project_id == project_id,
            Presence.user_id == user_id,
            Presence.tab_id == tab_id,
        )
    )
    return result.rowcount > 0

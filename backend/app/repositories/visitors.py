"""SQL for form messages and visit counts."""

import uuid
from datetime import date, datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import FormMessage, Publication, VisitCount


async def message_count(session: AsyncSession, publication_id: uuid.UUID) -> int:
    stmt = select(func.count()).where(FormMessage.publication_id == publication_id)
    return int(await session.scalar(stmt) or 0)


async def message_since(session: AsyncSession, publication_id: uuid.UUID, since: datetime) -> bool:
    stmt = select(FormMessage.id).where(
        FormMessage.publication_id == publication_id, FormMessage.created_at >= since
    )
    return await session.scalar(stmt.limit(1)) is not None


async def messages(
    session: AsyncSession, publication_id: uuid.UUID, *, offset: int = 0, limit: int | None = None
) -> list[FormMessage]:
    """Newest first."""
    stmt = (
        select(FormMessage)
        .where(FormMessage.publication_id == publication_id)
        .order_by(FormMessage.created_at.desc(), FormMessage.id)
        .offset(offset)
        .limit(limit)
    )
    return list((await session.scalars(stmt)).all())


async def delete_messages(
    session: AsyncSession, publication_id: uuid.UUID, message_id: uuid.UUID | None = None
) -> int:
    stmt = delete(FormMessage).where(FormMessage.publication_id == publication_id)
    if message_id is not None:
        stmt = stmt.where(FormMessage.id == message_id)
    return (await session.execute(stmt.returning(FormMessage.id))).scalars().all().__len__()


async def count_visit(
    session: AsyncSession,
    publication_id: uuid.UUID,
    org_id: uuid.UUID | None,
    day: date,
    page: str,
) -> None:
    stmt = insert(VisitCount).values(
        id=uuid.uuid4(),
        org_id=org_id,
        publication_id=publication_id,
        day=day,
        page=page,
        views=1,
    )
    await session.execute(
        stmt.on_conflict_do_update(
            index_elements=["publication_id", "day", "page"],
            set_={"views": VisitCount.views + 1},
        )
    )


async def visits(
    session: AsyncSession, publication_id: uuid.UUID, since: date
) -> list[tuple[date, str, int]]:
    stmt = (
        select(VisitCount.day, VisitCount.page, VisitCount.views)
        .where(VisitCount.publication_id == publication_id, VisitCount.day >= since)
        .order_by(VisitCount.day.desc(), VisitCount.views.desc(), VisitCount.page)
    )
    return [(d, p, v) for d, p, v in (await session.execute(stmt)).all()]


async def set_org(session: AsyncSession, publication_id: uuid.UUID, org_id: uuid.UUID) -> None:
    for model in (FormMessage, VisitCount):
        await session.execute(
            update(model).where(model.publication_id == publication_id).values(org_id=org_id)
        )


async def purge(session: AsyncSession, now: datetime, visit_days: int) -> None:
    """Messages past their site's retention, and counts past theirs."""
    keep = select(Publication.message_days).where(Publication.id == FormMessage.publication_id)
    await session.execute(
        delete(FormMessage)
        .where(FormMessage.created_at < now - func.make_interval(0, 0, 0, keep.scalar_subquery()))
        .execution_options(synchronize_session=False)
    )
    await session.execute(
        delete(VisitCount).where(VisitCount.day < (now - timedelta(days=visit_days)).date())
    )

"""Generic helpers. Org-owned rows are always fetched by (org_id, id), never by id alone."""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


async def add[T](session: AsyncSession, row: T) -> T:
    session.add(row)
    await session.flush()
    await session.refresh(row)
    return row


async def update[T](session: AsyncSession, row: T, values: dict[str, Any]) -> T:
    for key, value in values.items():
        setattr(row, key, value)
    await session.flush()
    await session.refresh(row)
    return row


async def delete(session: AsyncSession, row: Any) -> None:
    await session.delete(row)
    await session.flush()


async def get_in_org[T](
    session: AsyncSession,
    model: type[T],
    org_id: uuid.UUID,
    row_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> T | None:
    stmt = select(model).where(model.id == row_id, model.org_id == org_id)  # type: ignore[attr-defined]
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return await session.scalar(stmt)


async def list_in_org[T](
    session: AsyncSession, model: type[T], org_id: uuid.UUID, *where: Any, order_by: Any = None
) -> list[T]:
    stmt = select(model).where(model.org_id == org_id, *where)  # type: ignore[attr-defined]
    order = order_by if order_by is not None else model.created_at  # type: ignore[attr-defined]
    return list((await session.scalars(stmt.order_by(order, model.id))).all())  # type: ignore[attr-defined]

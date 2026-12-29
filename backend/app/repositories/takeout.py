"""Everything one organisation has, read a batch at a time. Runs as the system role."""

import uuid
from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy import Column, Table, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import Base
from app.models import (
    Blob,
    Delivery,
    DeliveryItem,
    Membership,
    Project,
    ProjectAsset,
    Resource,
    Review,
    ReviewFilm,
    User,
    Workspace,
)

BATCH = 200


def tables(left_out: set[str]) -> list[Table]:
    return sorted(
        (t for t in Base.metadata.tables.values() if "org_id" in t.c and t.name not in left_out),
        key=lambda t: t.name,
    )


async def _pages(session: AsyncSession, stmt: Any, key: Any) -> AsyncIterator[Any]:
    after = None
    while True:
        page = stmt if after is None else stmt.where(key > after)
        page = page.order_by(key).limit(BATCH)
        rows = list(await session.execute(page))
        for row in rows:
            yield row
        if len(rows) < BATCH:
            return
        after = rows[-1][0].id
        session.expunge_all()


async def projects(session: AsyncSession, org_id: uuid.UUID) -> AsyncIterator[Project]:
    """One at a time: a document can have many megabytes."""
    ids = await session.scalars(
        select(Project.id)
        .where(Project.org_id == org_id, Project.deleted_at.is_(None))
        .order_by(Project.created_at, Project.id)
    )
    for project_id in list(ids):
        project = await session.get(Project, project_id)
        if project is not None:
            yield project
            session.expunge(project)


async def files_of(session: AsyncSession, project: Project) -> list[tuple[str, int, str]]:
    stmt = (
        select(Blob.sha256, Blob.bytes, Blob.storage_key)
        .join(ProjectAsset, ProjectAsset.blob_id == Blob.id)
        .where(ProjectAsset.project_id == project.id)
        .order_by(Blob.sha256)
    )
    return [tuple(row) for row in (await session.execute(stmt)).all()]


def library(session: AsyncSession, org_id: uuid.UUID) -> AsyncIterator[tuple[Resource, Blob]]:
    stmt = (
        select(Resource, Blob)
        .join(Blob, Blob.id == Resource.blob_id)
        .where(Resource.org_id == org_id, Resource.deleted_at.is_(None))
    )
    return _pages(session, stmt, Resource.id)


async def delivered(
    session: AsyncSession, org_id: uuid.UUID
) -> AsyncIterator[tuple[Delivery, DeliveryItem, Blob]]:
    stmt = (
        select(DeliveryItem, Delivery, Blob)
        .join(Delivery, Delivery.id == DeliveryItem.delivery_id)
        .join(Blob, Blob.id == DeliveryItem.blob_id)
        .where(DeliveryItem.org_id == org_id)
    )
    async for item, delivery, blob in _pages(session, stmt, DeliveryItem.id):
        yield delivery, item, blob


async def films(
    session: AsyncSession, org_id: uuid.UUID
) -> AsyncIterator[tuple[Review, ReviewFilm, Blob]]:
    """Those waiting for a review to be opened are not of any round yet."""
    stmt = (
        select(ReviewFilm, Review, Blob)
        .join(Review, Review.id == ReviewFilm.review_id)
        .join(Blob, Blob.id == ReviewFilm.blob_id)
        .where(ReviewFilm.org_id == org_id)
    )
    async for film, review, blob in _pages(session, stmt, ReviewFilm.id):
        yield review, film, blob


async def workspace_names(session: AsyncSession, org_id: uuid.UUID) -> dict[uuid.UUID, str]:
    rows = await session.execute(
        select(Workspace.id, Workspace.name).where(Workspace.org_id == org_id)
    )
    return {row.id: row.name for row in rows}


async def people(session: AsyncSession, org_id: uuid.UUID) -> list[dict[str, Any]]:
    stmt = (
        select(User.id, User.display_name, User.email, Membership.role, Membership.status)
        .join(Membership, Membership.user_id == User.id)
        .where(Membership.org_id == org_id)
        .order_by(User.display_name, User.id)
    )
    return [dict(row._mapping) for row in (await session.execute(stmt)).all()]


async def rows(
    session: AsyncSession, org_id: uuid.UUID, table: Table, columns: list[Column]
) -> AsyncIterator[Any]:
    key = table.c.id
    after = None
    while True:
        stmt = select(*columns).where(table.c.org_id == org_id)
        if after is not None:
            stmt = stmt.where(key > after)
        found = (await session.execute(stmt.order_by(key).limit(BATCH))).mappings().all()
        for row in found:
            yield row
        if len(found) < BATCH:
            return
        after = found[-1]["id"]

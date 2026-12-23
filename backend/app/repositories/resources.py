import uuid
from collections.abc import Collection as IdSet
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import exists, false, func, or_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Blob,
    Collection,
    CollectionItem,
    Project,
    Resource,
    ResourceFolder,
    ResourceUsage,
)


@dataclass(frozen=True)
class Scope:
    """What the caller may see in the library: build it from the member's workspace levels."""

    org_id: uuid.UUID
    workspace_ids: list[uuid.UUID]
    org_wide: bool

    def clause(self, column):
        inside = column.in_(self.workspace_ids)
        return or_(inside, column.is_(None) if self.org_wide else false())


@dataclass(frozen=True)
class Filters:
    text: str | None = None
    kind: str | None = None
    tags: tuple[str, ...] = ()
    folder_id: uuid.UUID | None = None
    workspace_id: uuid.UUID | None = None
    collection_id: uuid.UUID | None = None
    blob_ids: tuple[uuid.UUID, ...] | None = None


def _visible(scope: Scope):
    return (
        select(Resource, Blob)
        .join(Blob, Blob.id == Resource.blob_id)
        .where(
            Resource.org_id == scope.org_id,
            Resource.deleted_at.is_(None),
            scope.clause(Resource.workspace_id),
        )
    )


def _like(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def search(
    session: AsyncSession,
    scope: Scope,
    filters: Filters,
    limit: int | None,
    after: tuple[datetime, uuid.UUID] | None = None,
) -> list[tuple[Resource, Blob]]:
    stmt = _visible(scope)
    if filters.text:
        pattern = _like(filters.text)
        stmt = stmt.where(or_(Resource.name.ilike(pattern), Resource.description.ilike(pattern)))
    if filters.kind:
        stmt = stmt.where(Resource.kind == filters.kind)
    if filters.tags:
        stmt = stmt.where(Resource.tags.contains(list(filters.tags)))
    if filters.folder_id:
        stmt = stmt.where(Resource.folder_id == filters.folder_id)
    if filters.workspace_id:
        stmt = stmt.where(Resource.workspace_id == filters.workspace_id)
    if filters.collection_id:
        stmt = stmt.where(
            exists().where(
                CollectionItem.collection_id == filters.collection_id,
                CollectionItem.resource_id == Resource.id,
            )
        )
    if filters.blob_ids is not None:
        stmt = stmt.where(Resource.blob_id.in_(filters.blob_ids))
    if after:
        stmt = stmt.where(tuple_(Resource.created_at, Resource.id) < tuple_(*after))
    stmt = stmt.order_by(Resource.created_at.desc(), Resource.id.desc())
    if limit is not None:
        stmt = stmt.limit(limit)
    return [(r, b) for r, b in (await session.execute(stmt)).all()]


async def get(
    session: AsyncSession, org_id: uuid.UUID, resource_id: uuid.UUID
) -> tuple[Resource, Blob] | None:
    stmt = (
        select(Resource, Blob)
        .join(Blob, Blob.id == Resource.blob_id)
        .where(Resource.org_id == org_id, Resource.id == resource_id, Resource.deleted_at.is_(None))
    )
    row = (await session.execute(stmt)).first()
    return (row[0], row[1]) if row else None


async def duplicated_blob_ids(session: AsyncSession, scope: Scope) -> list[uuid.UUID]:
    stmt = (
        _visible(scope)
        .with_only_columns(Resource.blob_id)
        .group_by(Resource.blob_id)
        .having(func.count() > 1)
    )
    return list((await session.scalars(stmt)).all())


async def usages(
    session: AsyncSession,
    org_id: uuid.UUID,
    resource_id: uuid.UUID,
    workspace_ids: IdSet[uuid.UUID],
) -> list[Project]:
    stmt = (
        select(Project.id, Project.name, Project.workspace_id, Project.updated_at)
        .join(ResourceUsage, ResourceUsage.project_id == Project.id)
        .where(
            ResourceUsage.org_id == org_id,
            ResourceUsage.resource_id == resource_id,
            Project.workspace_id.in_(workspace_ids),
            Project.deleted_at.is_(None),
        )
        .order_by(Project.updated_at.desc())
    )
    return list((await session.execute(stmt)).all())  # type: ignore[arg-type]


async def folder_is_empty(session: AsyncSession, folder_id: uuid.UUID) -> bool:
    child = exists().where(ResourceFolder.parent_id == folder_id)
    item = exists().where(Resource.folder_id == folder_id, Resource.deleted_at.is_(None))
    return not await session.scalar(select(or_(child, item)))


async def get_item(
    session: AsyncSession, collection_id: uuid.UUID, resource_id: uuid.UUID
) -> CollectionItem | None:
    return await session.scalar(
        select(CollectionItem).where(
            CollectionItem.collection_id == collection_id,
            CollectionItem.resource_id == resource_id,
        )
    )


async def collections_of(
    session: AsyncSession, scope: Scope, resource_ids: list[uuid.UUID]
) -> list[tuple[uuid.UUID, uuid.UUID, str]]:
    """(resource, collection, name) for the collections visible in `scope`."""
    stmt = (
        select(CollectionItem.resource_id, Collection.id, Collection.name)
        .join(Collection, Collection.id == CollectionItem.collection_id)
        .where(
            Collection.org_id == scope.org_id,
            CollectionItem.resource_id.in_(resource_ids),
            scope.clause(Collection.workspace_id),
        )
        .order_by(Collection.name, Collection.id)
    )
    return [(a, b, c) for a, b, c in (await session.execute(stmt)).all()]

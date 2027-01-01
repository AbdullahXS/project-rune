"""Which blobs nothing refers to any more. Runs as the system role, across tenants."""

import uuid
from datetime import datetime

from sqlalchemy import Text, cast, delete, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Blob,
    Delivery,
    DeliveryItem,
    Project,
    ProjectAsset,
    ProjectSnapshot,
    PublishedFile,
    RequestAttachment,
    Resource,
    ReviewAsset,
    ReviewFilm,
    ReviewViewFile,
)


def _no_rows_refer() -> list:
    """Foreign-key references. Something deleted still counts: it can be brought back until
    `bin_service` removes it for good."""
    return [
        ~exists().where(ProjectAsset.blob_id == Blob.id),
        ~exists().where(Resource.blob_id == Blob.id),
        ~exists().where(Resource.preview_blob_id == Blob.id),
        ~exists().where(RequestAttachment.blob_id == Blob.id),
        ~exists().where(ReviewAsset.blob_id == Blob.id),
        ~exists().where(ReviewFilm.blob_id == Blob.id),
        ~exists().where(ReviewViewFile.blob_id == Blob.id),
        ~exists().where(DeliveryItem.blob_id == Blob.id),
        ~exists().where(DeliveryItem.preview_blob_id == Blob.id),
        ~exists().where(Delivery.archive_blob_id == Blob.id),
        ~exists().where(PublishedFile.blob_id == Blob.id),
    ]


async def candidates(
    session: AsyncSession, cutoff: datetime, after: uuid.UUID | None, limit: int
) -> list[uuid.UUID]:
    stmt = select(Blob.id).where(Blob.touched_at < cutoff, *_no_rows_refer())
    if after is not None:
        stmt = stmt.where(Blob.id > after)
    return list((await session.scalars(stmt.order_by(Blob.id).limit(limit))).all())


async def lock_if_still_old(
    session: AsyncSession, blob_id: uuid.UUID, cutoff: datetime
) -> Blob | None:
    """Skips a blob that an upload is reusing or a new reference is being attached to."""
    return await session.scalar(
        select(Blob)
        .where(Blob.id == blob_id, Blob.touched_at < cutoff)
        .with_for_update(skip_locked=True)
    )


async def is_unreferenced(session: AsyncSession, blob: Blob, cutoff: datetime) -> bool:
    """Call with the row locked: a fresh statement sees references committed before the lock.

    Documents and snapshots name files by hash, so their text is searched too.
    """
    if not await session.scalar(select(Blob.id).where(Blob.id == blob.id, *_no_rows_refer())):
        return False
    mine = (
        Project.org_id == blob.org_id
        if blob.org_id
        else (Project.org_id.is_(None)) & (Project.owner_id == blob.user_id)
    )
    in_document = exists().where(mine, cast(Project.document, Text).contains(blob.sha256))
    in_snapshot = exists().where(
        ProjectSnapshot.project_id == Project.id,
        mine,
        cast(ProjectSnapshot.document, Text).contains(blob.sha256),
    )
    return not await session.scalar(select(or_(in_document, in_snapshot)))


async def delete_blob(session: AsyncSession, blob_id: uuid.UUID) -> None:
    await session.execute(delete(Blob).where(Blob.id == blob_id))


async def org_usage(session: AsyncSession, org_id: uuid.UUID) -> tuple[int, int]:
    """(bytes, files) stored for an organisation."""
    stmt = select(func.coalesce(func.sum(Blob.bytes), 0), func.count()).where(Blob.org_id == org_id)
    total, files = (await session.execute(stmt)).one()
    return int(total), files


async def personal_usage(session: AsyncSession, user_id: uuid.UUID) -> int:
    """Bytes a personal account takes: files, projects and versions, as they lie on the disk.
    Deleted projects count until they are erased."""
    files = select(func.coalesce(func.sum(Blob.bytes), 0)).where(Blob.user_id == user_id)
    mine = (Project.owner_id == user_id, Project.org_id.is_(None))
    stored = func.coalesce(func.sum(func.pg_column_size(Project.document)), 0)
    versions = func.coalesce(func.sum(func.pg_column_size(ProjectSnapshot.document)), 0)
    parts = (
        files,
        select(stored).where(*mine),
        select(versions).join(Project, Project.id == ProjectSnapshot.project_id).where(*mine),
    )
    return sum([int(await session.scalar(part) or 0) for part in parts])


async def stored_size(session: AsyncSession, project_id: uuid.UUID) -> int:
    size = select(func.pg_column_size(Project.document)).where(Project.id == project_id)
    return int(await session.scalar(size) or 0)

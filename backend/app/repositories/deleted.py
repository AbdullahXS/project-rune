"""What was deleted: finding it, bringing it back, and removing it for good."""

import uuid
from collections.abc import Collection
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Blob,
    Delivery,
    DeliveryItem,
    Membership,
    Organisation,
    Project,
    ProjectSnapshot,
    Publication,
    PublishedFile,
    RequestAttachment,
    Resource,
    Review,
    ReviewFilm,
    ShareLink,
    Takeout,
    Upload,
)

MODELS: dict[str, Any] = {"project": Project, "resource": Resource}


async def projects(
    session: AsyncSession,
    org_id: uuid.UUID | None,
    owner_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    limit: int,
) -> list[Any]:
    mine = (
        (Project.org_id == org_id) & Project.workspace_id.in_(workspace_ids)
        if org_id
        else Project.org_id.is_(None) & (Project.owner_id == owner_id)
    )
    stmt = (
        select(
            Project.id, Project.name, Project.workspace_id, Project.deleted_at, Project.erase_after
        )
        .where(mine, Project.deleted_at.is_not(None))
        .order_by(Project.deleted_at.desc(), Project.id)
        .limit(limit)
    )
    return list((await session.execute(stmt)).all())


async def resources(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    org_wide: bool,
    limit: int,
) -> list[Any]:
    where = Resource.workspace_id.in_(workspace_ids)
    if org_wide:
        where = or_(where, Resource.workspace_id.is_(None))
    stmt = (
        select(
            Resource.id,
            Resource.name,
            Resource.workspace_id,
            Resource.deleted_at,
            Resource.erase_after,
        )
        .where(Resource.org_id == org_id, where, Resource.deleted_at.is_not(None))
        .order_by(Resource.deleted_at.desc(), Resource.id)
        .limit(limit)
    )
    return list((await session.execute(stmt)).all())


async def one(session: AsyncSession, kind: str, row_id: uuid.UUID) -> Project | Resource | None:
    """No authorisation here: only app.services.bin_service may call this."""
    model = MODELS[kind]
    return await session.scalar(
        select(model)
        .where(model.id == row_id, model.deleted_at.is_not(None))
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def organisations_of(session: AsyncSession, user_id: uuid.UUID) -> list[Organisation]:
    """Deleted ones this person owns."""
    stmt = (
        select(Organisation)
        .join(Membership, Membership.org_id == Organisation.id)
        .where(
            Membership.user_id == user_id,
            Membership.role == "owner",
            Membership.status == "active",
            Organisation.deleted_at.is_not(None),
        )
        .order_by(Organisation.deleted_at.desc())
    )
    return list((await session.scalars(stmt)).all())


async def client_links(session: AsyncSession, org_id: uuid.UUID, now: datetime) -> int:
    """Links that open something today (or would, if the organisation came back)."""
    withdrawn = (
        select(Review.id)
        .join(Project, Project.id == Review.project_id)
        .where(Review.org_id == org_id, Project.deleted_at.is_not(None))
    )
    stmt = select(func.count()).where(
        ShareLink.org_id == org_id,
        ShareLink.revoked_at.is_(None),
        ShareLink.expires_at > now,
        or_(ShareLink.review_id.is_(None), ShareLink.review_id.not_in(withdrawn)),
    )
    return await session.scalar(stmt) or 0


async def review_links(session: AsyncSession, project_id: uuid.UUID, now: datetime) -> int:
    """Links to reviews of this project that open something today. Delivered files go on."""
    stmt = (
        select(func.count())
        .select_from(ShareLink)
        .join(Review, Review.id == ShareLink.review_id)
        .where(
            Review.project_id == project_id,
            ShareLink.revoked_at.is_(None),
            ShareLink.expires_at > now,
        )
    )
    return await session.scalar(stmt) or 0


async def due(session: AsyncSession, model: Any, now: datetime, limit: int) -> list[uuid.UUID]:
    """Only by the day written on the row. One without it is never touched."""
    stmt = select(model.id).where(model.deleted_at.is_not(None), model.erase_after <= now)
    return list((await session.scalars(stmt.order_by(model.erase_after).limit(limit))).all())


async def claim(
    session: AsyncSession, model: Any, row_id: uuid.UUID, due_by: datetime | None = None
) -> Any:
    """Locked, and still deleted: somebody may be bringing it back at this moment."""
    stmt = select(model).where(model.id == row_id, model.deleted_at.is_not(None))
    if due_by is not None:
        stmt = stmt.where(model.erase_after <= due_by)
    stmt = stmt.with_for_update(skip_locked=True).execution_options(populate_existing=True)
    return await session.scalar(stmt)


async def erase_project(session: AsyncSession, project_id: uuid.UUID) -> None:
    """The design with its versions, reviews and site. A delivery keeps its files and its record:
    it only no longer points at a design."""
    versions = select(ProjectSnapshot.id).where(ProjectSnapshot.project_id == project_id)
    await session.execute(
        update(DeliveryItem).where(DeliveryItem.snapshot_id.in_(versions)).values(snapshot_id=None)
    )
    await session.execute(delete(Review).where(Review.project_id == project_id))
    await session.execute(delete(Project).where(Project.id == project_id))


async def erase_resource(session: AsyncSession, resource_id: uuid.UUID) -> None:
    await session.execute(delete(Resource).where(Resource.id == resource_id))


async def stored_keys(session: AsyncSession, org_id: uuid.UUID) -> list[str]:
    rows = await session.execute(
        select(Blob.storage_key, Blob.thumb_key).where(Blob.org_id == org_id)
    )
    return [key for row in rows for key in row if key]


async def uploads_of(session: AsyncSession, org_id: uuid.UUID) -> list[Upload]:
    return list((await session.scalars(select(Upload).where(Upload.org_id == org_id))).all())


async def takeouts_of(session: AsyncSession, org_id: uuid.UUID) -> list[Takeout]:
    stmt = select(Takeout).where(Takeout.org_id == org_id)
    return list((await session.scalars(stmt.order_by(Takeout.created_at.desc()))).all())


async def expired_takeouts(session: AsyncSession, now: datetime) -> list[Takeout]:
    stmt = select(Takeout).where(Takeout.expires_at <= now).limit(100)
    return list((await session.scalars(stmt.with_for_update(skip_locked=True))).all())


async def erase_organisation(session: AsyncSession, org_id: uuid.UUID) -> None:
    """In this order because files and versions refuse to go while something names them."""
    await session.execute(delete(PublishedFile).where(PublishedFile.org_id == org_id))
    for model in (
        Publication,
        Delivery,
        RequestAttachment,
        ReviewFilm,
        Review,
        Resource,
        Project,
        Blob,
    ):
        await session.execute(delete(model).where(model.org_id == org_id))
    await session.execute(delete(Organisation).where(Organisation.id == org_id))

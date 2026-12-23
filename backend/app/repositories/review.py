import uuid
from collections.abc import Collection
from datetime import date, datetime

from sqlalchemy import select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Blob,
    Delivery,
    Project,
    ProjectSnapshot,
    Review,
    ReviewAsset,
    ReviewDecision,
    Reviewer,
    ShareLink,
    Workspace,
)


async def workspace(session: AsyncSession, workspace_id: uuid.UUID) -> Workspace | None:
    return await session.get(Workspace, workspace_id)


async def open_due_soon(session: AsyncSession, until: date) -> list[Review]:
    stmt = (
        select(Review)
        .where(Review.status == "open", Review.due_date <= until, Review.due_soon_sent_at.is_(None))
        .limit(200)
        .with_for_update(skip_locked=True)
    )
    return list((await session.scalars(stmt)).all())


async def undecided_members(session: AsyncSession, review_id: uuid.UUID) -> list[uuid.UUID]:
    decided = select(ReviewDecision.reviewer_id).where(
        ReviewDecision.review_id == review_id, ReviewDecision.superseded_at.is_(None)
    )
    stmt = select(Reviewer.user_id).where(
        Reviewer.review_id == review_id,
        Reviewer.user_id.is_not(None),
        Reviewer.id.not_in(decided),
    )
    return list((await session.scalars(stmt)).all())


async def list_reviews(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    project_id: uuid.UUID | None,
    job_id: uuid.UUID | None,
    status: str | None,
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Review]:
    stmt = select(Review).where(Review.org_id == org_id, Review.workspace_id.in_(workspace_ids))
    if project_id:
        stmt = stmt.where(Review.project_id == project_id)
    if job_id:
        stmt = stmt.where(Review.job_id == job_id)
    if status:
        stmt = stmt.where(Review.status == status)
    if after:
        stmt = stmt.where(tuple_(Review.created_at, Review.id) < tuple_(*after))
    stmt = stmt.order_by(Review.created_at.desc(), Review.id.desc()).limit(limit)
    return list((await session.scalars(stmt)).all())


async def reviewers(session: AsyncSession, review_id: uuid.UUID) -> list[Reviewer]:
    stmt = select(Reviewer).where(Reviewer.review_id == review_id)
    return list((await session.scalars(stmt.order_by(Reviewer.created_at, Reviewer.id))).all())


async def decisions(session: AsyncSession, review_id: uuid.UUID) -> list[ReviewDecision]:
    stmt = select(ReviewDecision).where(ReviewDecision.review_id == review_id)
    stmt = stmt.order_by(ReviewDecision.created_at, ReviewDecision.id)
    return list((await session.scalars(stmt)).all())


async def retire_decision(session: AsyncSession, reviewer_id: uuid.UUID, now: datetime) -> None:
    await session.execute(
        update(ReviewDecision)
        .where(ReviewDecision.reviewer_id == reviewer_id, ReviewDecision.superseded_at.is_(None))
        .values(superseded_at=now)
    )


async def snapshot(session: AsyncSession, snapshot_id: uuid.UUID) -> ProjectSnapshot | None:
    return await session.get(ProjectSnapshot, snapshot_id)


async def project(session: AsyncSession, project_id: uuid.UUID) -> Project | None:
    return await session.get(Project, project_id)


async def frozen_blob(session: AsyncSession, review_id: uuid.UUID, sha256: str) -> Blob | None:
    return await session.scalar(
        select(Blob)
        .join(ReviewAsset, ReviewAsset.blob_id == Blob.id)
        .where(ReviewAsset.review_id == review_id, Blob.sha256 == sha256)
    )


async def blob_by_id(
    session: AsyncSession, org_id: uuid.UUID, blob_id: uuid.UUID | None
) -> Blob | None:
    return await session.scalar(select(Blob).where(Blob.id == blob_id, Blob.org_id == org_id))


async def link_by_hash(
    session: AsyncSession, token_hash: str, *, for_update: bool = False
) -> ShareLink | None:
    stmt = select(ShareLink).where(ShareLink.token_hash == token_hash)
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return await session.scalar(stmt)


async def link_target(session: AsyncSession, link: ShareLink) -> Review | Delivery | None:
    if link.review_id:
        return await session.get(Review, link.review_id)
    return await session.get(Delivery, link.delivery_id)


async def links_for(
    session: AsyncSession,
    org_id: uuid.UUID,
    *,
    review_id: uuid.UUID | None = None,
    delivery_id: uuid.UUID | None = None,
) -> list[ShareLink]:
    where = ShareLink.review_id == review_id if review_id else ShareLink.delivery_id == delivery_id
    stmt = select(ShareLink).where(ShareLink.org_id == org_id, where)
    return list((await session.scalars(stmt.order_by(ShareLink.created_at, ShareLink.id))).all())

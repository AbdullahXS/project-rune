import uuid
from collections.abc import Collection
from datetime import date, datetime
from typing import Any

from sqlalchemy import delete, exists, func, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import (
    Blob,
    Client,
    CommentChange,
    Delivery,
    Membership,
    Notification,
    Project,
    ProjectSnapshot,
    Review,
    ReviewDecision,
    Reviewer,
    ReviewFilm,
    ReviewView,
    ReviewViewFile,
    ShareLink,
    User,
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


async def view_of(session: AsyncSession, review_id: uuid.UUID) -> ReviewView | None:
    return await session.scalar(select(ReviewView).where(ReviewView.review_id == review_id))


async def view_file(session: AsyncSession, view_id: uuid.UUID, name: str) -> Blob | None:
    return await session.scalar(
        select(Blob)
        .join(ReviewViewFile, ReviewViewFile.blob_id == Blob.id)
        .where(ReviewViewFile.view_id == view_id, ReviewViewFile.name == name)
    )


async def without_view(
    session: AsyncSession, org_id: uuid.UUID, workspaces: Collection[uuid.UUID], now: datetime
) -> list[Review]:
    """Reviews a link still leads to, and the earlier rounds such a link can show."""
    linked = (
        select(Review.id, Review.previous_id)
        .join(ShareLink, ShareLink.review_id == Review.id)
        .where(Review.org_id == org_id)
        .where(ShareLink.revoked_at.is_(None), ShareLink.expires_at > now)
        .cte("shown", recursive=True)
    )
    before = aliased(Review)
    shown = linked.union(
        select(before.id, before.previous_id).join(linked, linked.c.previous_id == before.id)
    )
    stmt = (
        select(Review)
        .join(Project, Project.id == Review.project_id)
        .where(Review.org_id == org_id, Review.workspace_id.in_(workspaces))
        .where(Project.deleted_at.is_(None), Review.id.in_(select(shown.c.id)))
        .where(~exists().where(ReviewView.review_id == Review.id))
        .order_by(Review.created_at.desc(), Review.id)
        .limit(50)
    )
    return list((await session.scalars(stmt)).all())


async def drop_unused_views(session: AsyncSession, before: datetime) -> None:
    await session.execute(
        delete(ReviewView).where(ReviewView.review_id.is_(None), ReviewView.created_at < before)
    )


async def told(session: AsyncSession, org_id: uuid.UUID, kind: str, object_id: uuid.UUID) -> bool:
    stmt = select(Notification.id).where(
        Notification.org_id == org_id,
        Notification.kind == kind,
        Notification.object_id == object_id,
    )
    return await session.scalar(stmt.limit(1)) is not None


async def put_comment_change(session: AsyncSession, change: CommentChange) -> None:
    row = {
        c.key: getattr(change, c.key)
        for c in CommentChange.__table__.columns
        if c.key not in ("id", "created_at")
    }
    statement = pg_insert(CommentChange).values(**row)
    # Two people resolve it at the same time: one record, the later one.
    await session.execute(statement.on_conflict_do_update(index_elements=["comment_id"], set_=row))


async def drop_comment_change(session: AsyncSession, comment_id: uuid.UUID) -> None:
    await session.execute(delete(CommentChange).where(CommentChange.comment_id == comment_id))


async def comment_changes(
    session: AsyncSession, comment_ids: list[uuid.UUID]
) -> dict[uuid.UUID, CommentChange]:
    rows = await session.scalars(
        select(CommentChange).where(CommentChange.comment_id.in_(comment_ids))
    )
    return {row.comment_id: row for row in rows}


async def films(session: AsyncSession, review_id: uuid.UUID) -> list[tuple[ReviewFilm, Blob]]:
    stmt = (
        select(ReviewFilm, Blob)
        .join(Blob, Blob.id == ReviewFilm.blob_id)
        .where(ReviewFilm.review_id == review_id)
        .order_by(ReviewFilm.name, ReviewFilm.id)
    )
    return [(film, blob) for film, blob in (await session.execute(stmt)).all()]


async def drop_unused_films(session: AsyncSession, before: datetime) -> None:
    await session.execute(
        delete(ReviewFilm).where(ReviewFilm.review_id.is_(None), ReviewFilm.created_at < before)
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


def _opens(now: datetime):
    """A link that leads somewhere today: deleting a project withdraws its reviews."""
    withdrawn = (
        select(Review.id)
        .join(Project, Project.id == Review.project_id)
        .where(Project.deleted_at.is_not(None))
    )
    return (
        ShareLink.revoked_at.is_(None),
        ShareLink.expires_at > now,
        or_(ShareLink.review_id.is_(None), ShareLink.review_id.not_in(withdrawn)),
    )


async def open_links(
    session: AsyncSession, org_id: uuid.UUID, now: datetime, maker: uuid.UUID | None = None
) -> list[Any]:
    """Every open link with what it leads to and who made it, newest first."""
    stmt = (
        select(
            ShareLink,
            func.coalesce(Review.title, Delivery.title).label("title"),
            Workspace.name.label("workspace_name"),
            Client.name.label("client_name"),
            User.display_name.label("maker_name"),
            func.coalesce(Membership.status, "left").label("maker_status"),
        )
        .join(Workspace, Workspace.id == ShareLink.workspace_id)
        .join(User, User.id == ShareLink.created_by)
        .outerjoin(Client, Client.id == Workspace.client_id)
        .outerjoin(Review, Review.id == ShareLink.review_id)
        .outerjoin(Delivery, Delivery.id == ShareLink.delivery_id)
        .outerjoin(
            Membership,
            (Membership.org_id == ShareLink.org_id) & (Membership.user_id == ShareLink.created_by),
        )
        .where(ShareLink.org_id == org_id, *_opens(now))
        .order_by(ShareLink.created_at.desc(), ShareLink.id.desc())
    )
    if maker is not None:
        stmt = stmt.where(ShareLink.created_by == maker)
    return list((await session.execute(stmt)).all())


async def count_open_links(
    session: AsyncSession, org_id: uuid.UUID, now: datetime, maker: uuid.UUID
) -> int:
    stmt = select(func.count()).where(
        ShareLink.org_id == org_id, ShareLink.created_by == maker, *_opens(now)
    )
    return await session.scalar(stmt) or 0


async def end_links_of(
    session: AsyncSession, org_id: uuid.UUID, now: datetime, maker: uuid.UUID
) -> list[uuid.UUID]:
    """Also those that open nothing at the moment: a deleted project can be brought back."""
    stmt = (
        update(ShareLink)
        .where(
            ShareLink.org_id == org_id,
            ShareLink.created_by == maker,
            ShareLink.revoked_at.is_(None),
            ShareLink.expires_at > now,
        )
        .values(revoked_at=now)
        .returning(ShareLink.id)
    )
    return list((await session.scalars(stmt)).all())

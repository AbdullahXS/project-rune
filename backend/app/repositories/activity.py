import uuid
from datetime import datetime

from sqlalchemy import and_, exists, or_, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Activity,
    Membership,
    Notification,
    NotificationPreference,
    Organisation,
    User,
)

Cursor = tuple[datetime, uuid.UUID]


async def list_activity(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: list[uuid.UUID],
    include_org_wide: bool,
    limit: int,
    after: Cursor | None,
    object_types: tuple[str, ...] | None = None,
) -> list[Activity]:
    scope = Activity.workspace_id.in_(workspace_ids)
    if include_org_wide:
        scope = or_(scope, Activity.workspace_id.is_(None))
    stmt = select(Activity).where(Activity.org_id == org_id, scope)
    if object_types is not None:
        stmt = stmt.where(Activity.object_type.in_(object_types))
    if after:
        stmt = stmt.where(tuple_(Activity.created_at, Activity.id) < tuple_(*after))
    stmt = stmt.order_by(Activity.created_at.desc(), Activity.id.desc()).limit(limit)
    return list((await session.scalars(stmt)).all())


async def list_notifications(
    session: AsyncSession, user_id: uuid.UUID, unread_only: bool, limit: int, after: Cursor | None
) -> list[Notification]:
    # Organisation notifications disappear with the membership.
    still_member = exists().where(
        and_(
            Membership.org_id == Notification.org_id,
            Membership.user_id == user_id,
            Membership.status == "active",
            Organisation.id == Membership.org_id,
            Organisation.deleted_at.is_(None),
        )
    )
    stmt = select(Notification).where(
        Notification.user_id == user_id, or_(Notification.org_id.is_(None), still_member)
    )
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    if after:
        stmt = stmt.where(tuple_(Notification.created_at, Notification.id) < tuple_(*after))
    stmt = stmt.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit)
    return list((await session.scalars(stmt)).all())


async def get_notification(
    session: AsyncSession, user_id: uuid.UUID, notification_id: uuid.UUID
) -> Notification | None:
    return await session.scalar(
        select(Notification).where(
            Notification.id == notification_id, Notification.user_id == user_id
        )
    )


async def mark_all_read(session: AsyncSession, user_id: uuid.UUID, now: datetime) -> None:
    await session.execute(
        update(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
        .values(read_at=now)
    )


async def preferences_of(session: AsyncSession, user_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict]:
    stmt = select(NotificationPreference).where(NotificationPreference.user_id.in_(user_ids))
    return {p.user_id: p.preferences for p in (await session.scalars(stmt)).all()}


async def emails_of(session: AsyncSession, user_ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    stmt = select(User.id, User.email).where(User.id.in_(user_ids), User.deleted_at.is_(None))
    return {row.id: row.email for row in (await session.execute(stmt)).all()}


async def names_of(session: AsyncSession, user_ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    stmt = select(User.id, User.display_name).where(User.id.in_(user_ids))
    return {row.id: row.display_name for row in (await session.execute(stmt)).all()}

"""Activity feed and notifications. Later milestones write through these two functions."""

import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Activity, Notification
from app.repositories import activity as activity_repo
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.services import access
from app.services.pagination import decode_cursor, page


async def record_activity(
    session: AsyncSession,
    *,
    org_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    verb: str,
    object_type: str,
    object_id: uuid.UUID,
    workspace_id: uuid.UUID | None = None,
    meta: dict[str, Any] | None = None,
) -> None:
    """Pass workspace_id whenever the object lives in one: it limits who can read the event.
    Do not put personal data in `meta`."""
    session.add(
        Activity(
            org_id=org_id,
            actor_id=actor_id,
            verb=verb,
            object_type=object_type,
            object_id=object_id,
            workspace_id=workspace_id,
            meta=meta or {},
        )
    )
    await session.flush()


async def notify(
    session: AsyncSession,
    *,
    user_ids: Iterable[uuid.UUID],
    kind: str,
    title: str,
    body: str = "",
    org_id: uuid.UUID | None = None,
    object_type: str | None = None,
    object_id: uuid.UUID | None = None,
) -> None:
    """With org_id, recipients who are not active members are silently dropped. The caller
    must only name people who may see the object."""
    recipients = set(user_ids)
    if org_id is not None and recipients:
        recipients &= await org_repo.active_member_ids(session, org_id)
    for user_id in recipients:
        session.add(
            Notification(
                user_id=user_id,
                org_id=org_id,
                kind=kind,
                title=title[:200],
                body=body,
                object_type=object_type,
                object_id=object_id,
            )
        )
    await session.flush()


async def list_activity(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, limit: int, cursor: str | None
) -> tuple[list[Activity], str | None]:
    after = decode_cursor(cursor)
    ctx = await access.authorize_org(session, user_id, org_id)
    levels = await access.workspace_levels(session, ctx)
    rows = await activity_repo.list_activity(
        session, org_id, list(levels), not ctx.is_guest, limit + 1, after
    )
    return page(rows, limit)


async def list_notifications(
    session: AsyncSession, user_id: uuid.UUID, unread_only: bool, limit: int, cursor: str | None
) -> tuple[list[Notification], str | None]:
    after = decode_cursor(cursor)
    rows = await activity_repo.list_notifications(session, user_id, unread_only, limit + 1, after)
    return page(rows, limit)


async def mark_read(
    session: AsyncSession, user_id: uuid.UUID, notification_id: uuid.UUID
) -> Notification:
    row = await activity_repo.get_notification(session, user_id, notification_id)
    if row is None:
        raise access.not_found("Notification not found")
    if row.read_at is None:
        await repo.update(session, row, {"read_at": datetime.now(UTC)})
    return row


async def mark_all_read(session: AsyncSession, user_id: uuid.UUID) -> None:
    await activity_repo.mark_all_read(session, user_id, datetime.now(UTC))

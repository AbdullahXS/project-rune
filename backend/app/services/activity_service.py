"""Activity feed and notifications. Later milestones write through these two functions."""

import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.email.jobs import queue_email
from app.models import Activity, Notification, NotificationPreference
from app.repositories import activity as activity_repo
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.services import access, events, live, queue, security_events
from app.services.pagination import decode_cursor, page

# Kinds a person can switch off; the value says whether they also go out by email.
NOTIFICATION_KINDS = {
    "job.assigned": True,
    "task.assigned": True,
    "mention": True,
    "comment.answered": False,
    "review.requested": True,
    "review.decided": True,
    "review.view_missing": True,
    "due_soon": True,
    "delivery.sent": True,
    "delivery.downloaded": True,
    "licence.ending": True,
    "request.updated": False,
    "form_message": True,
}
# What guests may see in the activity feed; production events stay internal.
GUEST_OBJECT_TYPES = ("request", "review", "project", "resource", "workspace")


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
    staff_only: bool = False,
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
    if verb in security_events.WATCHED:
        await security_events.record(
            session, org_id, actor_id, verb, object_type, object_id, meta or {}
        )
    await events.publish(session, org_id, verb, object_type, object_id, workspace_id, meta or {})
    await live.publish(
        session,
        "activity",
        org_id=org_id,
        workspace_id=workspace_id,
        object_type=object_type,
        object_id=object_id,
        staff_only=staff_only,
    )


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
    path: str = "#/",
) -> None:
    """With org_id, recipients who are not active members are silently dropped. The caller
    must only name people who may see the object. `path` is where an email leads."""
    recipients = set(user_ids)
    if org_id is not None and recipients:
        recipients &= await org_repo.active_member_ids(session, org_id)
    if not recipients:
        return
    chosen = await activity_repo.preferences_of(session, list(recipients))
    by_email = []
    in_app = []
    notices = []
    for user_id in recipients:
        preference = chosen.get(user_id, {}).get(kind, {})
        if NOTIFICATION_KINDS.get(kind) and preference.get("email", True):
            by_email.append(user_id)
        if not preference.get("in_app", True):
            continue
        in_app.append(user_id)
        notice = Notification(
            user_id=user_id,
            org_id=org_id,
            kind=kind,
            title=title[:200],
            body=body,
            object_type=object_type,
            object_id=object_id,
        )
        session.add(notice)
        notices.append(notice)
    await session.flush()
    await live.publish(session, "notifications", users=in_app)
    # The request and worker sessions carry the settings; email goes through the queue.
    settings = session.info.get("settings")
    if settings is not None and settings.vapid_private_key and notices:
        # Whose browsers show notices is looked up by the worker (push_service).
        ids = [str(n.id) for n in notices]
        await queue.enqueue(session, events.PUSH_NOTICES, {"notifications": ids})
    if settings is not None and by_email:
        for address in (await activity_repo.emails_of(session, by_email)).values():
            text = f"{body or title}\n\n{settings.public_app_url.rstrip('/')}/{path}\n"
            await queue_email(session, settings, address, title[:200], text)


async def get_preferences(session: AsyncSession, user_id: uuid.UUID) -> dict[str, dict[str, bool]]:
    stored = (await activity_repo.preferences_of(session, [user_id])).get(user_id, {})
    return {
        kind: {
            "in_app": stored.get(kind, {}).get("in_app", True),
            "email": emails and stored.get(kind, {}).get("email", True),
        }
        for kind, emails in NOTIFICATION_KINDS.items()
    }


async def set_preferences(
    session: AsyncSession, user_id: uuid.UUID, changes: dict[str, dict[str, bool]]
) -> dict[str, dict[str, bool]]:
    unknown = set(changes) - set(NOTIFICATION_KINDS)
    if unknown:
        raise AppError(422, "unknown_kind", "Unknown notification kind", sorted(unknown))
    row = await session.get(NotificationPreference, user_id)
    if row is None:
        row = await repo.add(session, NotificationPreference(user_id=user_id, preferences={}))
    merged = {**row.preferences}
    for kind, values in changes.items():
        merged[kind] = {**merged.get(kind, {}), **values}
    row.preferences = merged
    await session.flush()
    return await get_preferences(session, user_id)


async def list_activity(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, limit: int, cursor: str | None
) -> tuple[list[Activity], str | None]:
    after = decode_cursor(cursor)
    ctx = await access.authorize_org(session, user_id, org_id)
    levels = await access.workspace_levels(session, ctx)
    rows = await activity_repo.list_activity(
        session,
        org_id,
        list(levels),
        ctx.sees_org_wide,
        limit + 1,
        after,
        GUEST_OBJECT_TYPES if ctx.is_guest else None,
    )
    rows, next_cursor = page(rows, limit)
    names = await activity_repo.names_of(session, {r.actor_id for r in rows if r.actor_id})
    for row in rows:
        row.actor_name = names.get(row.actor_id)  # display name only, never an address
    return rows, next_cursor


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

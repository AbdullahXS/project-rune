"""Notices that arrive while Rune is closed (ADR-0052). Off until a person switches them on in a
browser, and only on a server whose operator set VAPID_PRIVATE_KEY.

A browser's record belongs to one person and to the session it was made in: signing out, by the
person or from another device, ends it. Everything is sent by the worker, never by the request or
job that caused the notice.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import outbound, push_crypto
from app.core.config import Settings
from app.core.errors import AppError
from app.core.logging import get_logger
from app.models import Notification, PushDevice
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import push as push_repo
from app.services import events, live, queue

MAX_BROWSERS = 10  # of one person; the oldest makes room
SECONDS = 5.0
_GONE = (404, 410)
# When a push service does not answer. After that the notice is only in the app.
_AGAIN = (timedelta(minutes=1), timedelta(minutes=10), timedelta(hours=1))


async def switch_on(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    session_id: uuid.UUID | None,
    endpoint: str,
    p256dh: str,
    auth: str,
) -> None:
    if not settings.vapid_private_key:
        raise AppError(404, "push_not_configured", "This server sends no notices to browsers")
    if session_id is None:
        raise AppError(422, "push_needs_session", "Sign in with the browser that shows notices")
    try:
        if not endpoint.isascii() or not endpoint.isprintable():
            raise ValueError("not an address")
        outbound.check_url(endpoint)
        push_crypto.check_keys(p256dh, auth)
    except ValueError as exc:
        raise AppError(422, "bad_subscription", "This browser's answer can't be used") from exc
    await push_repo.keep(
        session,
        user_id=user_id,
        session_id=session_id,
        endpoint=endpoint,
        p256dh=p256dh,
        auth=auth,
    )
    await push_repo.keep_newest(session, user_id, MAX_BROWSERS)


async def switch_off(session: AsyncSession, user_id: uuid.UUID, endpoint: str) -> None:
    await push_repo.forget(session, user_id, endpoint)


@queue.handler(events.PUSH_NOTICES)
async def _fan_out(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    """One job for each browser, so one that fails is tried again alone."""
    ids = [uuid.UUID(i) for i in payload["notifications"]]
    async with ctx.session_factory() as session, session.begin():
        for notice_id, device_id in await push_repo.pairs(session, ids):
            job = {"notification": str(notice_id), "device": str(device_id)}
            await queue.enqueue(session, events.SEND_PUSH, job)


async def _may_see(session: AsyncSession, notice: Notification) -> bool:
    """The same as in the app: notices of an organisation go with the membership."""
    if notice.org_id is None:
        return True
    membership = await org_repo.get_membership(session, notice.org_id, notice.user_id)
    active = membership is not None and membership.status == "active"
    return active and await org_repo.get_org(session, notice.org_id) is not None


@queue.handler(events.SEND_PUSH)
async def _send(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    key = ctx.settings.vapid_private_key
    if not key:  # switched off since
        return
    async with ctx.session_factory() as session, session.begin():
        notice = await session.get(Notification, uuid.UUID(payload["notification"]))
        device = await session.get(PushDevice, uuid.UUID(payload["device"]))
        if notice is None or device is None or notice.user_id != device.user_id:
            return
        if not await live.session_alive(session, device.user_id, device.session_id):
            await repo.delete(session, device)
            return
        if notice.read_at is not None or not await _may_see(session, notice):
            return
        # Only the title: a locked screen is read by others, and the rest is one click away.
        text = json.dumps({"id": str(notice.id), "title": notice.title}, ensure_ascii=False)
        endpoint, p256dh, auth, device_id = device.endpoint, device.p256dh, device.auth, device.id

    # No connection to the database is held while the push service answers.
    status, problem = 0, ""
    try:
        reply = await outbound.request(
            "POST",
            endpoint,
            headers={
                "Authorization": push_crypto.authorization(
                    key, ctx.settings.push_subject, endpoint
                ),
                "Content-Encoding": "aes128gcm",
                "Content-Type": "application/octet-stream",
                "TTL": "86400",
            },
            content=push_crypto.encrypt(text.encode(), p256dh, auth),
            seconds=SECONDS,
        )
        status = reply.status
    except Exception as exc:  # no such name, a blocked address, time-out, TLS
        problem = type(exc).__name__
    if 200 <= status < 300:
        return
    async with ctx.session_factory() as session, session.begin():
        if status in _GONE:  # the browser took its permission back
            device = await session.get(PushDevice, device_id)
            if device is not None:
                await repo.delete(session, device)
            return
        tried = int(payload.get("tried", 0))
        # Any other refusal will be the same next time.
        if (status == 0 or status == 429 or status >= 500) and tried < len(_AGAIN):
            again = {**payload, "tried": tried + 1}
            await queue.enqueue(
                session, events.SEND_PUSH, again, run_at=datetime.now(UTC) + _AGAIN[tried]
            )
            return
    get_logger().warning("push_given_up", status=status, error_type=problem)

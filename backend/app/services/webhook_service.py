"""Webhook endpoints (admins) and their delivery by the worker."""

import hashlib
import hmac
import json
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import outbound, security
from app.core.config import Settings
from app.core.crypto import decrypt, encrypt
from app.core.errors import AppError
from app.models import Organisation, WebhookDelivery, WebhookEndpoint
from app.repositories import base as repo
from app.repositories import platform as platform_repo
from app.services import access, entitlements, events, queue
from app.services.access import OrgContext
from app.services.activity_service import record_activity
from app.services.pagination import decode_cursor, page

MAX_ENDPOINTS = 20
DISABLE_AFTER = 20  # consecutive failed attempts
ROTATION_OVERLAP = timedelta(hours=24)
SECRET_PREFIX = "whsec_"  # noqa: S105  (a label, not a secret)


async def _admin(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> OrgContext:
    return await access.authorize_org(session, user_id, org_id, "admin")


async def _endpoint(
    session: AsyncSession, org_id: uuid.UUID, endpoint_id: uuid.UUID
) -> WebhookEndpoint:
    row = await repo.get_in_org(session, WebhookEndpoint, org_id, endpoint_id)
    if row is None:
        raise access.not_found("Webhook not found")
    return row


def _check(url: str | None, wanted: list[str] | None) -> None:
    if url is not None:
        try:
            outbound.check_url(url)
        except outbound.BlockedAddress as exc:
            raise AppError(422, "blocked_address", str(exc)) from exc
    if wanted is not None and (bad := sorted(set(wanted) - set(events.EVENTS))):
        raise AppError(422, "unknown_event", "Unknown event", bad)


async def _log(
    session: AsyncSession, ctx: OrgContext, endpoint: WebhookEndpoint, verb: str
) -> None:
    await record_activity(
        session,
        org_id=ctx.org_id,
        actor_id=ctx.user_id,
        verb=verb,
        object_type="webhook",
        object_id=endpoint.id,
    )


def _new_secret(settings: Settings) -> tuple[str, str]:
    secret = SECRET_PREFIX + security.new_url_token()
    return secret, encrypt(settings, "webhook", secret)


async def create_endpoint(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    url: str,
    wanted: list[str],
    description: str,
) -> tuple[WebhookEndpoint, str]:
    ctx = await _admin(session, user_id, org_id)
    _check(url, wanted)
    await entitlements.require_feature(session, ctx.org, "api")
    if len(await repo.list_in_org(session, WebhookEndpoint, org_id)) >= MAX_ENDPOINTS:
        raise AppError(409, "too_many_webhooks", f"At most {MAX_ENDPOINTS} webhooks")
    secret, sealed = _new_secret(settings)
    row = await repo.add(
        session,
        WebhookEndpoint(
            org_id=org_id,
            url=url,
            events=sorted(set(wanted)),
            description=description,
            secret=sealed,
            created_by=user_id,
        ),
    )
    await _log(session, ctx, row, "webhook.created")
    return row, secret


async def list_endpoints(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[WebhookEndpoint]:
    await _admin(session, user_id, org_id)
    return await repo.list_in_org(session, WebhookEndpoint, org_id)


async def update_endpoint(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    endpoint_id: uuid.UUID,
    values: dict[str, Any],
) -> WebhookEndpoint:
    ctx = await _admin(session, user_id, org_id)
    row = await _endpoint(session, org_id, endpoint_id)
    _check(values.get("url"), values.get("events"))
    if values.get("active"):
        values |= {"failures": 0, "disabled_reason": ""}
    await repo.update(session, row, values)
    await _log(session, ctx, row, "webhook.updated")
    return row


async def delete_endpoint(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, endpoint_id: uuid.UUID
) -> None:
    ctx = await _admin(session, user_id, org_id)
    row = await _endpoint(session, org_id, endpoint_id)
    await _log(session, ctx, row, "webhook.deleted")
    await repo.delete(session, row)


async def rotate_secret(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    endpoint_id: uuid.UUID,
) -> tuple[WebhookEndpoint, str]:
    """The old secret also signs for a day, so receivers can switch without missing events."""
    ctx = await _admin(session, user_id, org_id)
    row = await _endpoint(session, org_id, endpoint_id)
    secret, sealed = _new_secret(settings)
    await repo.update(
        session,
        row,
        {
            "secret": sealed,
            "previous_secret": row.secret,
            "previous_expires_at": datetime.now(UTC) + ROTATION_OVERLAP,
        },
    )
    await _log(session, ctx, row, "webhook.secret_rotated")
    return row, secret


async def list_deliveries(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    endpoint_id: uuid.UUID,
    limit: int,
    cursor: str | None,
) -> tuple[list[WebhookDelivery], str | None]:
    after = decode_cursor(cursor)
    await _admin(session, user_id, org_id)
    await _endpoint(session, org_id, endpoint_id)
    rows = await platform_repo.deliveries_page(session, org_id, endpoint_id, limit + 1, after)
    return page(rows, limit)


async def send_test(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, endpoint_id: uuid.UUID
) -> WebhookDelivery:
    await _admin(session, user_id, org_id)
    row = await _endpoint(session, org_id, endpoint_id)
    return await events.queue_webhook(session, row, "webhook.test", {})


async def redeliver(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    endpoint_id: uuid.UUID,
    delivery_id: uuid.UUID,
) -> WebhookDelivery:
    """Same payload and event id again, so receivers can deduplicate."""
    await _admin(session, user_id, org_id)
    row = await repo.get_in_org(session, WebhookDelivery, org_id, delivery_id)
    if row is None or row.endpoint_id != endpoint_id:
        raise access.not_found("Delivery not found")
    await repo.update(session, row, {"status": "pending", "error": ""})
    await queue.enqueue(session, events.SEND_WEBHOOK, {"delivery_id": str(row.id)})
    return row


def signature(secrets_: list[str], timestamp: int, body: bytes) -> str:
    """`t=<unix>,v1=<hex>[,v1=<hex>]`: HMAC-SHA256 of "<t>." + body with each live secret."""
    signed = f"{timestamp}.".encode() + body
    parts = [hmac.new(s.encode(), signed, hashlib.sha256).hexdigest() for s in secrets_]
    return ",".join([f"t={timestamp}", *(f"v1={p}" for p in parts)])


class DeliveryFailed(RuntimeError):
    pass


@queue.handler(events.SEND_WEBHOOK)
async def send_webhook(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    delivery_id = uuid.UUID(payload["delivery_id"])
    async with ctx.session_factory() as session:
        delivery = await session.get(WebhookDelivery, delivery_id)
        if delivery is None or delivery.status == "delivered":
            return
        endpoint = await session.get(WebhookEndpoint, delivery.endpoint_id)
        org = await session.get(Organisation, delivery.org_id)
        if endpoint is None or org is None or org.deleted_at or not endpoint.active:
            return
        live = [decrypt(ctx.settings, "webhook", endpoint.secret)]
        if endpoint.previous_secret and endpoint.previous_expires_at > datetime.now(UTC):
            live.append(decrypt(ctx.settings, "webhook", endpoint.previous_secret))
        url, event = endpoint.url, delivery.event
        body = json.dumps(delivery.payload, separators=(",", ":"), sort_keys=True).encode()

    headers = {
        "Content-Type": "application/json",
        "User-Agent": "Rune-Webhooks/1",
        "Rune-Event": event,
        "Rune-Delivery": str(delivery_id),
        "Rune-Signature": signature(live, int(time.time()), body),
    }
    status, excerpt, error = None, "", ""
    try:
        reply = await outbound.request("POST", url, headers=headers, content=body)
        status, excerpt = reply.status, reply.body[:500].decode("utf-8", "replace")
        if not 200 <= status < 300:
            error = f"HTTP {status}"
    except outbound.BlockedAddress as exc:
        error = str(exc)
    except Exception as exc:  # timeouts, TLS and connection errors
        error = type(exc).__name__

    async with ctx.session_factory() as session, session.begin():
        delivery = await session.get(WebhookDelivery, delivery_id, with_for_update=True)
        endpoint = await session.get(WebhookEndpoint, delivery.endpoint_id, with_for_update=True)
        delivery.attempts += 1
        delivery.response_status = status
        delivery.response_excerpt = excerpt.replace("\x00", "")
        delivery.error = error
        if not error:
            delivery.status, delivery.delivered_at = "delivered", datetime.now(UTC)
            endpoint.failures = 0
            return
        delivery.status = "failed"
        endpoint.failures += 1
        if endpoint.failures >= DISABLE_AFTER:
            endpoint.active = False
            endpoint.disabled_reason = f"{endpoint.failures} failures in a row: {error}"[:500]
    raise DeliveryFailed  # the queue retries with backoff

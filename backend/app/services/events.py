"""Turns activity into outgoing webhooks and chat notifications, through the queue.

Webhook payloads carry ids only; receivers fetch what they are allowed to see from /v1.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import WebhookDelivery, WebhookEndpoint
from app.repositories import base as repo
from app.repositories import platform as platform_repo
from app.services import queue

SEND_WEBHOOK = "webhook.send"
NOTIFY_CHAT = "integration.notify"
EXPORT_DELIVERY = "integration.export"
PUSH_NOTICES = "push.notices"
SEND_PUSH = "push.send"

EVENTS: dict[str, str] = {
    "project.created": "A project was created",
    "project.deleted": "A project was deleted",
    "resource.created": "A file was added to the library",
    "resource.deleted": "A file was removed from the library",
    "request.submitted": "A request was submitted",
    "request.accepted": "A request was accepted",
    "request.declined": "A request was declined",
    "job.created": "A job was created",
    "job.moved": "A job changed status",
    "review.opened": "A review was opened",
    "review.approved": "A review was approved",
    "review.changes_requested": "Changes were requested",
    "delivery.sent": "A delivery was sent",
    "delivery.downloaded": "A delivery was downloaded",
    "delivery.received": "A recipient confirmed receipt",
}
CHAT_EVENTS = tuple(EVENTS)


async def queue_webhook(
    session: AsyncSession, endpoint: WebhookEndpoint, event: str, data: dict[str, Any]
) -> WebhookDelivery:
    delivery_id = uuid.uuid4()
    delivery = await repo.add(
        session,
        WebhookDelivery(
            id=delivery_id,
            org_id=endpoint.org_id,
            endpoint_id=endpoint.id,
            event=event,
            payload={
                "id": str(delivery_id),
                "type": event,
                "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
                "organisation_id": str(endpoint.org_id),
                "data": data,
            },
        ),
    )
    await queue.enqueue(session, SEND_WEBHOOK, {"delivery_id": str(delivery_id)})
    return delivery


async def publish(
    session: AsyncSession,
    org_id: uuid.UUID,
    event: str,
    object_type: str,
    object_id: uuid.UUID,
    workspace_id: uuid.UUID | None,
    meta: dict[str, Any],
) -> None:
    if event not in EVENTS:
        return
    data = {
        "object_type": object_type,
        "object_id": str(object_id),
        "workspace_id": None if workspace_id is None else str(workspace_id),
    }
    for endpoint in await platform_repo.subscribed_endpoints(session, org_id, event):
        await queue_webhook(session, endpoint, event, data)
    for integration in await platform_repo.subscribed_integrations(session, org_id, event):
        title = str(meta.get("title") or meta.get("name") or "")[:200]
        await queue.enqueue(
            session,
            NOTIFY_CHAT,
            {"integration_id": str(integration.id), "event": event, "title": title},
        )

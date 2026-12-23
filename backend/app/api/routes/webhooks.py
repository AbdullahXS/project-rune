import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, default_rate_limit
from app.schemas.platform import (
    EventOut,
    WebhookCreate,
    WebhookCreated,
    WebhookDeliveryOut,
    WebhookDeliveryPage,
    WebhookOut,
    WebhookUpdate,
)
from app.services import events, webhook_service

router = APIRouter(
    prefix="/orgs/{org_id}/webhooks",
    tags=["webhooks"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def list_webhooks(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[WebhookOut]:
    rows = await webhook_service.list_endpoints(session, user.id, org_id)
    return [WebhookOut.model_validate(r) for r in rows]


@router.get("/events")
async def list_events(org_id: uuid.UUID, user: CurrentUser) -> list[EventOut]:
    return [EventOut(name=k, description=v) for k, v in events.EVENTS.items()]


@router.post("", status_code=201)
async def create_webhook(
    org_id: uuid.UUID,
    body: WebhookCreate,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> WebhookCreated:
    row, secret = await webhook_service.create_endpoint(
        session, settings, user.id, org_id, body.url, body.events, body.description
    )
    return WebhookCreated(**WebhookOut.model_validate(row).model_dump(), secret=secret)


@router.patch("/{webhook_id}")
async def update_webhook(
    org_id: uuid.UUID,
    webhook_id: uuid.UUID,
    body: WebhookUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> WebhookOut:
    return WebhookOut.model_validate(
        await webhook_service.update_endpoint(session, user.id, org_id, webhook_id, body.changes())
    )


@router.delete("/{webhook_id}", status_code=204)
async def delete_webhook(
    org_id: uuid.UUID, webhook_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await webhook_service.delete_endpoint(session, user.id, org_id, webhook_id)
    return Response(status_code=204)


@router.post("/{webhook_id}/rotate-secret")
async def rotate_secret(
    org_id: uuid.UUID,
    webhook_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> WebhookCreated:
    row, secret = await webhook_service.rotate_secret(
        session, settings, user.id, org_id, webhook_id
    )
    return WebhookCreated(**WebhookOut.model_validate(row).model_dump(), secret=secret)


@router.post("/{webhook_id}/test", status_code=202)
async def test_webhook(
    org_id: uuid.UUID, webhook_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> WebhookDeliveryOut:
    return WebhookDeliveryOut.model_validate(
        await webhook_service.send_test(session, user.id, org_id, webhook_id)
    )


@router.get("/{webhook_id}/deliveries")
async def list_deliveries(
    org_id: uuid.UUID,
    webhook_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> WebhookDeliveryPage:
    rows, next_cursor = await webhook_service.list_deliveries(
        session, user.id, org_id, webhook_id, limit, cursor
    )
    return WebhookDeliveryPage(
        items=[WebhookDeliveryOut.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.post("/{webhook_id}/deliveries/{delivery_id}/redeliver", status_code=202)
async def redeliver(
    org_id: uuid.UUID,
    webhook_id: uuid.UUID,
    delivery_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> WebhookDeliveryOut:
    return WebhookDeliveryOut.model_validate(
        await webhook_service.redeliver(session, user.id, org_id, webhook_id, delivery_id)
    )

"""Members issuing and revoking the links that `share.py` serves."""

import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, default_rate_limit
from app.core.config import Settings
from app.schemas.review import LinkCreate, LinkCreated, LinkOut, OpenLink
from app.services import link_service

router = APIRouter(
    prefix="/orgs/{org_id}", tags=["share links"], dependencies=[Depends(default_rate_limit)]
)


async def _create(
    session: SessionDep,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    kind: str,
    target_id: uuid.UUID,
    body: LinkCreate,
) -> LinkCreated:
    link, token, queued = await link_service.create_link(
        session,
        settings,
        user_id,
        org_id,
        kind,
        target_id,
        permissions=list(body.permissions),
        expires_in_days=body.expires_in_days,
        passcode=body.passcode,
        recipient_name=body.recipient_name,
        recipient_email=body.recipient_email or "",
    )
    return LinkCreated(**link_service.link_fields(link), token=token, email_queued=queued)


@router.post("/reviews/{review_id}/links", status_code=201)
async def create_review_link(
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    body: LinkCreate,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> LinkCreated:
    return await _create(session, settings, user.id, org_id, "review", review_id, body)


@router.get("/reviews/{review_id}/links")
async def list_review_links(
    org_id: uuid.UUID, review_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[LinkOut]:
    rows = await link_service.list_links(session, user.id, org_id, "review", review_id)
    return [LinkOut.model_validate(link_service.link_fields(r)) for r in rows]


@router.post("/deliveries/{delivery_id}/links", status_code=201)
async def create_delivery_link(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    body: LinkCreate,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> LinkCreated:
    return await _create(session, settings, user.id, org_id, "delivery", delivery_id, body)


@router.get("/deliveries/{delivery_id}/links")
async def list_delivery_links(
    org_id: uuid.UUID, delivery_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[LinkOut]:
    rows = await link_service.list_links(session, user.id, org_id, "delivery", delivery_id)
    return [LinkOut.model_validate(link_service.link_fields(r)) for r in rows]


@router.get("/open-links")
async def list_open_links(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep, maker: uuid.UUID | None = None
) -> list[OpenLink]:
    """Every link that opens something today, with its maker. For managers and above."""
    rows = await link_service.list_open(session, user.id, org_id, maker)
    return [OpenLink.model_validate(r) for r in rows]


@router.delete("/share-links/{link_id}", status_code=204)
async def revoke_link(
    org_id: uuid.UUID, link_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await link_service.revoke_link(session, user.id, org_id, link_id)
    return Response(status_code=204)

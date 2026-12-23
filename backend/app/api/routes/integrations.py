import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, default_rate_limit
from app.schemas.integration import (
    ChatIn,
    ChatKind,
    IntegrationOut,
    Kind,
    OidcIn,
    S3In,
    TestOut,
)
from app.services import integration_service as service

router = APIRouter(
    prefix="/orgs/{org_id}/integrations",
    tags=["integrations"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def list_integrations(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[IntegrationOut]:
    rows = await service.list_integrations(session, user.id, org_id)
    return [IntegrationOut.model_validate(r) for r in rows]


@router.put("/chat/{kind}")
async def configure_chat(
    org_id: uuid.UUID,
    kind: ChatKind,
    body: ChatIn,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> IntegrationOut:
    return IntegrationOut.model_validate(
        await service.configure_chat(
            session, settings, user.id, org_id, kind, body.url, body.events, body.enabled
        )
    )


@router.put("/s3_export")
async def configure_s3(
    org_id: uuid.UUID,
    body: S3In,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> IntegrationOut:
    return IntegrationOut.model_validate(
        await service.configure_s3(session, settings, user.id, org_id, body.model_dump())
    )


@router.put("/oidc")
async def configure_oidc(
    org_id: uuid.UUID,
    body: OidcIn,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> IntegrationOut:
    return IntegrationOut.model_validate(
        await service.configure_oidc(session, settings, user.id, org_id, body.model_dump())
    )


@router.post("/{kind}/test")
async def test_integration(
    org_id: uuid.UUID,
    kind: Kind,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> TestOut:
    return TestOut.model_validate(
        await service.test_integration(session, settings, user.id, org_id, kind)
    )


@router.post("/s3_export/deliveries/{delivery_id}", status_code=202)
async def export_delivery(
    org_id: uuid.UUID, delivery_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await service.queue_export(session, user.id, org_id, delivery_id)
    return Response(status_code=202)


@router.delete("/{kind}", status_code=204)
async def remove_integration(
    org_id: uuid.UUID, kind: Kind, user: CurrentUser, session: SessionDep
) -> Response:
    await service.remove(session, user.id, org_id, kind)
    return Response(status_code=204)

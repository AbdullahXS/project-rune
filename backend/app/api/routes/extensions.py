import uuid

from fastapi import APIRouter, Body, Depends, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, default_rate_limit
from app.schemas.platform import (
    CatalogueEntry,
    Consent,
    ExtensionOut,
    ExtensionTokenOut,
    InstallIn,
    PackageOut,
)
from app.services import extension_service

router = APIRouter(
    prefix="/orgs/{org_id}/extensions",
    tags=["extensions"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("/catalogue")
async def catalogue(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> list[CatalogueEntry]:
    rows = await extension_service.catalogue(session, settings, user.id, org_id)
    return [CatalogueEntry.model_validate(r) for r in rows]


@router.get("")
async def list_extensions(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> list[ExtensionOut]:
    rows = await extension_service.list_installed(session, settings, user.id, org_id)
    return [ExtensionOut.model_validate(r) for r in rows]


@router.post("", status_code=201)
async def install_extension(
    org_id: uuid.UUID,
    body: InstallIn,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> ExtensionOut:
    return ExtensionOut.model_validate(
        await extension_service.install(
            session, settings, user.id, org_id, body.extension_id, body.accepted_permissions
        )
    )


@router.post("/{extension_id}/update")
async def update_extension(
    org_id: uuid.UUID,
    extension_id: str,
    body: Consent,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> ExtensionOut:
    return ExtensionOut.model_validate(
        await extension_service.update_version(
            session, settings, user.id, org_id, extension_id, body.accepted_permissions
        )
    )


@router.post("/{extension_id}/enable")
async def enable_extension(
    org_id: uuid.UUID,
    extension_id: str,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> ExtensionOut:
    return ExtensionOut.model_validate(
        await extension_service.set_enabled(session, settings, user.id, org_id, extension_id, True)
    )


@router.post("/{extension_id}/disable")
async def disable_extension(
    org_id: uuid.UUID,
    extension_id: str,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> ExtensionOut:
    return ExtensionOut.model_validate(
        await extension_service.set_enabled(session, settings, user.id, org_id, extension_id, False)
    )


@router.put("/{extension_id}/config")
async def configure_extension(
    org_id: uuid.UUID,
    extension_id: str,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    values: dict = Body(),
) -> ExtensionOut:
    return ExtensionOut.model_validate(
        await extension_service.configure(session, settings, user.id, org_id, extension_id, values)
    )


@router.delete("/{extension_id}", status_code=204)
async def uninstall_extension(
    org_id: uuid.UUID, extension_id: str, user: CurrentUser, session: SessionDep
) -> Response:
    await extension_service.uninstall(session, user.id, org_id, extension_id)
    return Response(status_code=204)


@router.post("/{extension_id}/token")
async def extension_token(
    org_id: uuid.UUID,
    extension_id: str,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> ExtensionTokenOut:
    return ExtensionTokenOut.model_validate(
        await extension_service.issue_token(session, settings, user.id, org_id, extension_id)
    )


@router.get("/{extension_id}/package")
async def extension_package(
    org_id: uuid.UUID,
    extension_id: str,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> PackageOut:
    return PackageOut.model_validate(
        await extension_service.package(session, settings, user.id, org_id, extension_id)
    )

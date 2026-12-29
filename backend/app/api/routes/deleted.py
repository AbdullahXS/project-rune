"""Recently deleted, and an organisation's archive to take away."""

import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import (
    CurrentUser,
    SessionDep,
    SettingsDep,
    StorageDep,
    auth_rate_limit,
    default_rate_limit,
)
from app.api.files import stream_attachment
from app.schemas.account import PasswordIn
from app.schemas.deleted import (
    ClientLinks,
    DeletedList,
    DeletedOrganisation,
    DeletedRef,
    TakeoutOut,
)
from app.services import bin_service, takeout_service
from app.storage import takeout_key

router = APIRouter(tags=["deleted"], dependencies=[Depends(default_rate_limit)])


@router.get("/deleted")
async def list_deleted(
    user: CurrentUser, session: SessionDep, settings: SettingsDep, org_id: uuid.UUID | None = None
) -> DeletedList:
    """Personal projects, or with `org_id` the projects and library items of an organisation."""
    return DeletedList.model_validate(await bin_service.listing(session, settings, user.id, org_id))


@router.post("/deleted/restore", status_code=204)
async def restore_deleted(body: DeletedRef, user: CurrentUser, session: SessionDep) -> Response:
    await bin_service.restore(session, user.id, body.kind, body.id)
    return Response(status_code=204)


@router.post("/deleted/erase", status_code=204)
async def erase_deleted(body: DeletedRef, user: CurrentUser, session: SessionDep) -> Response:
    """For good. Delivered files stay in the record of their delivery."""
    await bin_service.erase_now(session, user.id, body.kind, body.id)
    return Response(status_code=204)


@router.get("/deleted/organisations")
async def list_deleted_organisations(
    user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> list[DeletedOrganisation]:
    rows = await bin_service.deleted_organisations(session, settings, user.id)
    return [DeletedOrganisation.model_validate(r) for r in rows]


@router.post("/deleted/organisations/{org_id}/restore", status_code=204)
async def restore_organisation(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await bin_service.restore_organisation(session, user.id, org_id)
    return Response(status_code=204)


@router.post(
    "/deleted/organisations/{org_id}/erase",
    status_code=202,
    dependencies=[Depends(auth_rate_limit)],
)
async def erase_organisation(
    org_id: uuid.UUID, body: PasswordIn, user: CurrentUser, session: SessionDep
) -> Response:
    """With everything in it, files included. Cannot be undone."""
    await bin_service.erase_organisation_now(session, user, org_id, body.password)
    return Response(status_code=202)


@router.get("/orgs/{org_id}/client-links")
async def count_client_links(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ClientLinks:
    """How many links stop working when the organisation is deleted. For its owners."""
    return ClientLinks(working=await bin_service.client_links(session, user.id, org_id))


@router.get("/projects/{project_id}/client-links")
async def count_review_links(
    project_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ClientLinks:
    """How many review links stop working when the project is deleted."""
    return ClientLinks(working=await bin_service.review_links(session, user.id, project_id))


@router.get("/orgs/{org_id}/takeouts")
async def list_takeouts(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[TakeoutOut]:
    rows = await takeout_service.listing(session, user.id, org_id)
    return [TakeoutOut.model_validate(r) for r in rows]


@router.post("/orgs/{org_id}/takeouts", status_code=202)
async def ask_for_takeout(org_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> TakeoutOut:
    """An archive of everything the organisation has here, made in the background."""
    return TakeoutOut.model_validate(await takeout_service.ask(session, user.id, org_id))


@router.get("/orgs/{org_id}/takeouts/{takeout_id}/file")
async def download_takeout(
    org_id: uuid.UUID,
    takeout_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> Response:
    row, name = await takeout_service.download(session, user.id, org_id, takeout_id)
    chunks = storage.stream(takeout_key(row.id))
    return stream_attachment(chunks, "application/zip", name, row.bytes)


@router.delete("/orgs/{org_id}/takeouts/{takeout_id}", status_code=204)
async def remove_takeout(
    org_id: uuid.UUID,
    takeout_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> Response:
    await takeout_service.remove(session, storage, user.id, org_id, takeout_id)
    return Response(status_code=204)

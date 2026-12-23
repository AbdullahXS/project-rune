import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.models import Organisation
from app.schemas.org import OrgCreate, OrgOut, OrgUpdate, StorageUsageOut
from app.services import blob_gc, org_service

router = APIRouter(
    prefix="/orgs", tags=["organisations"], dependencies=[Depends(default_rate_limit)]
)


def _out(org: Organisation, role: str) -> OrgOut:
    return OrgOut(
        id=org.id,
        name=org.name,
        slug=org.slug,
        kind=org.kind,
        profile=org.profile,
        created_at=org.created_at,
        role=role,
    )


@router.get("")
async def list_organisations(user: CurrentUser, session: SessionDep) -> list[OrgOut]:
    return [_out(*row) for row in await org_service.list_organisations(session, user.id)]


@router.post("", status_code=201)
async def create_organisation(body: OrgCreate, user: CurrentUser, session: SessionDep) -> OrgOut:
    return _out(
        *await org_service.create_organisation(
            session, user.id, body.name, body.kind, body.profile.model_dump()
        )
    )


@router.get("/{org_id}")
async def get_organisation(org_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> OrgOut:
    return _out(*await org_service.get_organisation(session, user.id, org_id))


@router.patch("/{org_id}")
async def update_organisation(
    org_id: uuid.UUID, body: OrgUpdate, user: CurrentUser, session: SessionDep
) -> OrgOut:
    return _out(*await org_service.update_organisation(session, user.id, org_id, body.changes()))


@router.delete("/{org_id}", status_code=204)
async def delete_organisation(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await org_service.delete_organisation(session, user.id, org_id)
    return Response(status_code=204)


@router.get("/{org_id}/storage-usage")
async def storage_usage(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> StorageUsageOut:
    return StorageUsageOut(**await blob_gc.storage_usage(session, user.id, org_id))

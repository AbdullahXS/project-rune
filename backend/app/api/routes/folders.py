import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.resource import FolderCreate, FolderOut, FolderUpdate
from app.services import resource_service

router = APIRouter(
    prefix="/orgs/{org_id}/folders", tags=["folders"], dependencies=[Depends(default_rate_limit)]
)


@router.get("")
async def list_folders(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[FolderOut]:
    rows = await resource_service.list_folders(session, user.id, org_id)
    return [FolderOut.model_validate(r) for r in rows]


@router.post("", status_code=201)
async def create_folder(
    org_id: uuid.UUID, body: FolderCreate, user: CurrentUser, session: SessionDep
) -> FolderOut:
    return FolderOut.model_validate(
        await resource_service.create_folder(
            session, user.id, org_id, body.name, body.workspace_id, body.parent_id
        )
    )


@router.patch("/{folder_id}")
async def update_folder(
    org_id: uuid.UUID,
    folder_id: uuid.UUID,
    body: FolderUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> FolderOut:
    return FolderOut.model_validate(
        await resource_service.update_folder(session, user.id, org_id, folder_id, body.changes())
    )


@router.delete("/{folder_id}", status_code=204)
async def delete_folder(
    org_id: uuid.UUID, folder_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await resource_service.delete_folder(session, user.id, org_id, folder_id)
    return Response(status_code=204)

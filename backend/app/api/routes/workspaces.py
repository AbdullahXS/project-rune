import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.models import Workspace
from app.schemas.org import (
    GrantOut,
    GrantPut,
    WorkspaceCreate,
    WorkspaceOut,
    WorkspaceUpdate,
)
from app.services import workspace_service

router = APIRouter(
    prefix="/orgs/{org_id}/workspaces",
    tags=["workspaces"],
    dependencies=[Depends(default_rate_limit)],
)


def _out(row: Workspace, level: str) -> WorkspaceOut:
    return WorkspaceOut(
        id=row.id,
        name=row.name,
        client_id=row.client_id,
        restricted=row.restricted,
        archived_at=row.archived_at,
        created_at=row.created_at,
        level=level,
    )


@router.get("")
async def list_workspaces(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[WorkspaceOut]:
    rows = await workspace_service.list_workspaces(session, user.id, org_id)
    return [_out(*row) for row in rows]


@router.post("", status_code=201)
async def create_workspace(
    org_id: uuid.UUID, body: WorkspaceCreate, user: CurrentUser, session: SessionDep
) -> WorkspaceOut:
    return _out(
        *await workspace_service.create_workspace(
            session, user.id, org_id, body.name, body.client_id, body.restricted
        )
    )


@router.get("/{workspace_id}")
async def get_workspace(
    org_id: uuid.UUID, workspace_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> WorkspaceOut:
    return _out(*await workspace_service.get_workspace(session, user.id, org_id, workspace_id))


@router.patch("/{workspace_id}")
async def update_workspace(
    org_id: uuid.UUID,
    workspace_id: uuid.UUID,
    body: WorkspaceUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> WorkspaceOut:
    return _out(
        *await workspace_service.update_workspace(
            session, user.id, org_id, workspace_id, body.changes()
        )
    )


@router.get("/{workspace_id}/grants")
async def list_grants(
    org_id: uuid.UUID, workspace_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[GrantOut]:
    rows = await workspace_service.list_grants(session, user.id, org_id, workspace_id)
    return [GrantOut.model_validate(r) for r in rows]


@router.put("/{workspace_id}/grants/{user_id}")
async def put_grant(
    org_id: uuid.UUID,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
    body: GrantPut,
    user: CurrentUser,
    session: SessionDep,
) -> GrantOut:
    return GrantOut.model_validate(
        await workspace_service.set_grant(
            session, user.id, org_id, workspace_id, user_id, body.level
        )
    )


@router.delete("/{workspace_id}/grants/{user_id}", status_code=204)
async def delete_grant(
    org_id: uuid.UUID,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await workspace_service.remove_grant(session, user.id, org_id, workspace_id, user_id)
    return Response(status_code=204)

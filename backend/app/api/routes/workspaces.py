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


async def _views(
    session: SessionDep, org_id: uuid.UUID, rows: list[tuple[Workspace, str]]
) -> list[WorkspaceOut]:
    clients = await workspace_service.client_refs(session, org_id, [w for w, _ in rows])
    return [_out(w, level, clients.get(w.client_id)) for w, level in rows]


async def _view(
    session: SessionDep, org_id: uuid.UUID, seen: tuple[Workspace, str]
) -> WorkspaceOut:
    return (await _views(session, org_id, [seen]))[0]


def _out(row: Workspace, level: str, client: dict | None) -> WorkspaceOut:
    return WorkspaceOut(
        client=client,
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
    return await _views(session, org_id, rows)


@router.post("", status_code=201)
async def create_workspace(
    org_id: uuid.UUID, body: WorkspaceCreate, user: CurrentUser, session: SessionDep
) -> WorkspaceOut:
    seen = await workspace_service.create_workspace(
        session, user.id, org_id, body.name, body.client_id, body.restricted
    )
    return await _view(session, org_id, seen)


@router.get("/{workspace_id}")
async def get_workspace(
    org_id: uuid.UUID, workspace_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> WorkspaceOut:
    seen = await workspace_service.get_workspace(session, user.id, org_id, workspace_id)
    return await _view(session, org_id, seen)


@router.patch("/{workspace_id}")
async def update_workspace(
    org_id: uuid.UUID,
    workspace_id: uuid.UUID,
    body: WorkspaceUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> WorkspaceOut:
    seen = await workspace_service.update_workspace(
        session, user.id, org_id, workspace_id, body.changes()
    )
    return await _view(session, org_id, seen)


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

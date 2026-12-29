"""Workspaces (the isolation unit inside an organisation) and their grants."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Client, Workspace, WorkspaceGrant
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import workspaces as workspace_repo
from app.services import access, security_events
from app.services.activity_service import notify, record_activity

Seen = tuple[Workspace, str]  # workspace and the caller's level


async def list_workspaces(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[Seen]:
    ctx = await access.authorize_org(session, user_id, org_id)
    levels = await access.workspace_levels(session, ctx)
    rows = await repo.list_in_org(session, Workspace, org_id, order_by=Workspace.name)
    return [(w, levels[w.id]) for w in rows if w.id in levels]


async def get_workspace(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, workspace_id: uuid.UUID
) -> Seen:
    ctx = await access.authorize_org(session, user_id, org_id)
    return await access.authorize_workspace(session, ctx, workspace_id)


async def create_workspace(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    name: str,
    client_id: uuid.UUID | None,
    restricted: bool,
) -> Seen:
    await access.authorize_org(session, user_id, org_id, "manager")
    if client_id is not None and not await repo.get_in_org(session, Client, org_id, client_id):
        raise access.not_found("Client not found")
    workspace = await repo.add(
        session,
        Workspace(org_id=org_id, name=name, client_id=client_id, restricted=restricted),
    )
    await record_activity(
        session,
        org_id=org_id,
        actor_id=user_id,
        verb="workspace.created",
        object_type="workspace",
        object_id=workspace.id,
        workspace_id=workspace.id,
        meta={"name": name},
    )
    return workspace, "edit"


async def _managed(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, workspace_id: uuid.UUID
) -> Workspace:
    """Management ignores the archived flag, so a workspace can be restored."""
    ctx = await access.authorize_org(session, user_id, org_id, "manager")
    workspace, _ = await access.authorize_workspace(session, ctx, workspace_id)
    return workspace


async def update_workspace(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    workspace_id: uuid.UUID,
    values: dict[str, Any],
) -> Seen:
    workspace = await _managed(session, user_id, org_id, workspace_id)
    archived = values.pop("archived", None)
    if archived is not None:
        values["archived_at"] = datetime.now(UTC) if archived else None
    if values:
        await repo.update(session, workspace, values)
    return workspace, "edit"


async def list_grants(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, workspace_id: uuid.UUID
) -> list[WorkspaceGrant]:
    await _managed(session, user_id, org_id, workspace_id)
    return await repo.list_in_org(
        session, WorkspaceGrant, org_id, WorkspaceGrant.workspace_id == workspace_id
    )


async def set_grant(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    workspace_id: uuid.UUID,
    member_id: uuid.UUID,
    level: str,
) -> WorkspaceGrant:
    workspace = await _managed(session, user_id, org_id, workspace_id)
    if member_id not in await org_repo.active_member_ids(session, org_id):
        raise access.not_found("Member not found")
    grant = await workspace_repo.get_grant(session, org_id, workspace_id, member_id)
    await security_events.record(
        session, org_id, user_id, "access.granted", "user", member_id,
        {"workspace_id": str(workspace_id), "level": level},
    )  # fmt: skip
    if grant is not None:
        return await repo.update(session, grant, {"level": level})
    grant = await repo.add(
        session,
        WorkspaceGrant(org_id=org_id, workspace_id=workspace_id, user_id=member_id, level=level),
    )
    await notify(
        session,
        user_ids=[member_id],
        org_id=org_id,
        kind="workspace.granted",
        title=f"You were given access to {workspace.name}",
        object_type="workspace",
        object_id=workspace_id,
    )
    return grant


async def remove_grant(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    workspace_id: uuid.UUID,
    member_id: uuid.UUID,
) -> None:
    await _managed(session, user_id, org_id, workspace_id)
    grant = await workspace_repo.get_grant(session, org_id, workspace_id, member_id)
    if grant is None:
        raise access.not_found("Grant not found")
    await repo.delete(session, grant)
    await security_events.record(
        session, org_id, user_id, "access.removed", "user", member_id,
        {"workspace_id": str(workspace_id)},
    )  # fmt: skip


async def client_refs(
    session: AsyncSession, org_id: uuid.UUID, rows: list[Workspace]
) -> dict[uuid.UUID, dict[str, Any]]:
    """Client id and name for workspaces the caller has already been allowed to see."""
    wanted = {w.client_id for w in rows if w.client_id}
    if not wanted:
        return {}
    clients = await repo.list_in_org(
        session, Client, org_id, Client.id.in_(wanted), order_by=Client.name
    )
    return {c.id: {"id": c.id, "name": c.name} for c in clients}

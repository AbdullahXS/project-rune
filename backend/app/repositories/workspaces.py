import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Workspace, WorkspaceGrant


async def grants_for_user(
    session: AsyncSession, org_id: uuid.UUID, user_id: uuid.UUID
) -> dict[uuid.UUID, str]:
    stmt = select(WorkspaceGrant.workspace_id, WorkspaceGrant.level).where(
        WorkspaceGrant.org_id == org_id, WorkspaceGrant.user_id == user_id
    )
    rows = (await session.execute(stmt)).all()
    return {row.workspace_id: row.level for row in rows}


async def grants_in(
    session: AsyncSession, org_id: uuid.UUID, workspace_id: uuid.UUID
) -> dict[uuid.UUID, str]:
    stmt = select(WorkspaceGrant.user_id, WorkspaceGrant.level).where(
        WorkspaceGrant.org_id == org_id, WorkspaceGrant.workspace_id == workspace_id
    )
    return {row.user_id: row.level for row in (await session.execute(stmt)).all()}


async def get_grant(
    session: AsyncSession, org_id: uuid.UUID, workspace_id: uuid.UUID, user_id: uuid.UUID
) -> WorkspaceGrant | None:
    return await session.scalar(
        select(WorkspaceGrant).where(
            WorkspaceGrant.org_id == org_id,
            WorkspaceGrant.workspace_id == workspace_id,
            WorkspaceGrant.user_id == user_id,
        )
    )


async def client_has_workspaces(
    session: AsyncSession, org_id: uuid.UUID, client_id: uuid.UUID
) -> bool:
    return bool(
        await session.scalar(
            select(Workspace.id)
            .where(Workspace.org_id == org_id, Workspace.client_id == client_id)
            .limit(1)
        )
    )

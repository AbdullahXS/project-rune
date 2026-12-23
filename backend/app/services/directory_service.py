"""Teams and clients: internal records, invisible to guests."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Client, Team, TeamMember
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import workspaces as workspace_repo
from app.services import access, entitlements


async def _team(session: AsyncSession, org_id: uuid.UUID, team_id: uuid.UUID) -> Team:
    team = await repo.get_in_org(session, Team, org_id, team_id)
    if team is None:
        raise access.not_found("Team not found")
    return team


async def _unique_team_name(session: AsyncSession, org_id: uuid.UUID, name: str) -> None:
    if await org_repo.team_by_name(session, org_id, name):
        raise AppError(409, "name_taken", "A team with this name already exists")


async def list_teams(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> list[Team]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    return await repo.list_in_org(session, Team, org_id, order_by=Team.name)


async def create_team(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, name: str, department: str
) -> Team:
    await access.authorize_org(session, user_id, org_id, "manager")
    await _unique_team_name(session, org_id, name)
    return await repo.add(session, Team(org_id=org_id, name=name, department=department))


async def update_team(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    team_id: uuid.UUID,
    values: dict[str, Any],
) -> Team:
    await access.authorize_org(session, user_id, org_id, "manager")
    team = await _team(session, org_id, team_id)
    if values.get("name") not in (None, team.name):
        await _unique_team_name(session, org_id, values["name"])
    return await repo.update(session, team, values)


async def delete_team(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, team_id: uuid.UUID
) -> None:
    await access.authorize_org(session, user_id, org_id, "manager")
    await repo.delete(session, await _team(session, org_id, team_id))


async def list_team_members(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, team_id: uuid.UUID
) -> list[Any]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    await _team(session, org_id, team_id)
    rows = await repo.list_in_org(session, TeamMember, org_id, TeamMember.team_id == team_id)
    return await org_repo.list_members(session, org_id, [r.user_id for r in rows])


async def add_team_member(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    team_id: uuid.UUID,
    member_id: uuid.UUID,
) -> None:
    await access.authorize_org(session, user_id, org_id, "manager")
    await _team(session, org_id, team_id)
    if member_id not in await org_repo.active_member_ids(session, org_id):
        raise access.not_found("Member not found")
    if await org_repo.get_team_member(session, org_id, team_id, member_id) is None:
        await repo.add(session, TeamMember(org_id=org_id, team_id=team_id, user_id=member_id))


async def remove_team_member(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    team_id: uuid.UUID,
    member_id: uuid.UUID,
) -> None:
    await access.authorize_org(session, user_id, org_id, "manager")
    row = await org_repo.get_team_member(session, org_id, team_id, member_id)
    if row is None:
        raise access.not_found("Member not found")
    await repo.delete(session, row)


async def _client(session: AsyncSession, org_id: uuid.UUID, client_id: uuid.UUID) -> Client:
    client = await repo.get_in_org(session, Client, org_id, client_id)
    if client is None:
        raise access.not_found("Client not found")
    return client


async def list_clients(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[Client]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    return await repo.list_in_org(session, Client, org_id, order_by=Client.name)


async def get_client(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, client_id: uuid.UUID
) -> Client:
    await access.authorize_org(session, user_id, org_id, "viewer")
    return await _client(session, org_id, client_id)


async def create_client(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, values: dict[str, Any]
) -> Client:
    await access.authorize_org(session, user_id, org_id, "manager")
    await entitlements.require_room(session, org_id, "clients")
    return await repo.add(session, Client(org_id=org_id, **values))


async def update_client(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    client_id: uuid.UUID,
    values: dict[str, Any],
) -> Client:
    await access.authorize_org(session, user_id, org_id, "manager")
    client = await _client(session, org_id, client_id)
    return await repo.update(session, client, {**values, "updated_at": datetime.now(UTC)})


async def delete_client(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, client_id: uuid.UUID
) -> None:
    await access.authorize_org(session, user_id, org_id, "admin")
    client = await _client(session, org_id, client_id)
    if await workspace_repo.client_has_workspaces(session, org_id, client_id):
        raise AppError(409, "client_in_use", "Archive this client: it still has workspaces")
    await repo.delete(session, client)

import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.org import MemberOut, TeamCreate, TeamMemberAdd, TeamOut, TeamUpdate
from app.services import directory_service

router = APIRouter(
    prefix="/orgs/{org_id}/teams", tags=["teams"], dependencies=[Depends(default_rate_limit)]
)


@router.get("")
async def list_teams(org_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> list[TeamOut]:
    rows = await directory_service.list_teams(session, user.id, org_id)
    return [TeamOut.model_validate(r) for r in rows]


@router.post("", status_code=201)
async def create_team(
    org_id: uuid.UUID, body: TeamCreate, user: CurrentUser, session: SessionDep
) -> TeamOut:
    return TeamOut.model_validate(
        await directory_service.create_team(session, user.id, org_id, body.name, body.department)
    )


@router.patch("/{team_id}")
async def update_team(
    org_id: uuid.UUID,
    team_id: uuid.UUID,
    body: TeamUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> TeamOut:
    return TeamOut.model_validate(
        await directory_service.update_team(session, user.id, org_id, team_id, body.changes())
    )


@router.delete("/{team_id}", status_code=204)
async def delete_team(
    org_id: uuid.UUID, team_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await directory_service.delete_team(session, user.id, org_id, team_id)
    return Response(status_code=204)


@router.get("/{team_id}/members")
async def list_team_members(
    org_id: uuid.UUID, team_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[MemberOut]:
    rows = await directory_service.list_team_members(session, user.id, org_id, team_id)
    return [MemberOut.model_validate(r) for r in rows]


@router.post("/{team_id}/members", status_code=204)
async def add_team_member(
    org_id: uuid.UUID,
    team_id: uuid.UUID,
    body: TeamMemberAdd,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await directory_service.add_team_member(session, user.id, org_id, team_id, body.user_id)
    return Response(status_code=204)


@router.delete("/{team_id}/members/{user_id}", status_code=204)
async def remove_team_member(
    org_id: uuid.UUID,
    team_id: uuid.UUID,
    user_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await directory_service.remove_team_member(session, user.id, org_id, team_id, user_id)
    return Response(status_code=204)

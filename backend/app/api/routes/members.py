import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.org import MemberOut, MemberUpdate
from app.services import org_service

router = APIRouter(
    prefix="/orgs/{org_id}", tags=["members"], dependencies=[Depends(default_rate_limit)]
)


@router.get("/members")
async def list_members(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[MemberOut]:
    rows = await org_service.list_members(session, user.id, org_id)
    return [MemberOut.model_validate(r) for r in rows]


@router.patch("/members/{user_id}")
async def update_member(
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    body: MemberUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> MemberOut:
    row = await org_service.change_member(session, user.id, org_id, user_id, body.role, body.status)
    return MemberOut.model_validate(row)


@router.delete("/members/{user_id}", status_code=204)
async def remove_member(
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    links: Literal["keep", "end"] | None = None,
) -> Response:
    """`links` says what becomes of the links to clients that they made. Without it they stay
    open and the owners and admins are told."""
    await org_service.remove_member(session, user.id, org_id, user_id, links)
    return Response(status_code=204)


@router.post("/leave", status_code=204)
async def leave_organisation(org_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> Response:
    await org_service.leave(session, user.id, org_id)
    return Response(status_code=204)

"""The security log of an organisation (owners) and everybody's own recent sign-ins."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.security import SecurityEntry, SecurityPage, SignInOut
from app.services import security_log

router = APIRouter(tags=["security"], dependencies=[Depends(default_rate_limit)])


@router.get("/orgs/{org_id}/security-log")
async def read_security_log(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    kind: Annotated[list[str] | None, Query(max_length=40)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    cursor: str | None = None,
) -> SecurityPage:
    rows, next_cursor = await security_log.read(session, user.id, org_id, kind or [], limit, cursor)
    return SecurityPage(
        items=[SecurityEntry.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.get("/auth/sign-ins")
async def my_sign_ins(user: CurrentUser, session: SessionDep) -> list[SignInOut]:
    """The last fifty tries at this account, failed ones included. Kept for 90 days."""
    return [SignInOut.model_validate(r) for r in await security_log.sign_ins(session, user.id)]

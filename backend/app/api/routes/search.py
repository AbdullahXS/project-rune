import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.production import SearchHit
from app.services import search_service

router = APIRouter(dependencies=[Depends(default_rate_limit)])


@router.get("/orgs/{org_id}/search", tags=["search"])
async def search(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    q: Annotated[str, Query(min_length=1, max_length=200)],
    types: Annotated[list[str] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> list[SearchHit]:
    """Up to `limit` hits per type."""
    rows = await search_service.search(session, user.id, org_id, q, types, limit)
    return [SearchHit.model_validate(r) for r in rows]

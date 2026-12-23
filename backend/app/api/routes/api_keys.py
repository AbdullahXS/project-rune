import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.platform import ApiKeyCreate, ApiKeyCreated, ApiKeyOut, ScopeOut
from app.services import apikey_service, scopes

router = APIRouter(
    prefix="/orgs/{org_id}/api-keys",
    tags=["api keys"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def list_keys(org_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> list[ApiKeyOut]:
    rows = await apikey_service.list_keys(session, user.id, org_id)
    return [ApiKeyOut.model_validate(r) for r in rows]


@router.get("/scopes")
async def list_scopes(org_id: uuid.UUID, user: CurrentUser) -> list[ScopeOut]:
    return [ScopeOut(name=k, description=v) for k, v in scopes.SCOPES.items()]


@router.post("", status_code=201)
async def create_key(
    org_id: uuid.UUID, body: ApiKeyCreate, user: CurrentUser, session: SessionDep
) -> ApiKeyCreated:
    key, token = await apikey_service.create_key(
        session,
        user.id,
        org_id,
        body.name,
        body.scopes,
        body.workspace_ids,
        body.expires_in_days,
    )
    return ApiKeyCreated(**ApiKeyOut.model_validate(key).model_dump(), token=token)


@router.delete("/{key_id}", status_code=204)
async def revoke_key(
    org_id: uuid.UUID, key_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await apikey_service.revoke_key(session, user.id, org_id, key_id)
    return Response(status_code=204)

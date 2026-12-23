import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.org import ClientCreate, ClientOut, ClientUpdate
from app.services import directory_service

router = APIRouter(
    prefix="/orgs/{org_id}/clients", tags=["clients"], dependencies=[Depends(default_rate_limit)]
)


@router.get("")
async def list_clients(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[ClientOut]:
    rows = await directory_service.list_clients(session, user.id, org_id)
    return [ClientOut.model_validate(r) for r in rows]


@router.post("", status_code=201)
async def create_client(
    org_id: uuid.UUID, body: ClientCreate, user: CurrentUser, session: SessionDep
) -> ClientOut:
    return ClientOut.model_validate(
        await directory_service.create_client(session, user.id, org_id, body.model_dump())
    )


@router.get("/{client_id}")
async def get_client(
    org_id: uuid.UUID, client_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ClientOut:
    return ClientOut.model_validate(
        await directory_service.get_client(session, user.id, org_id, client_id)
    )


@router.patch("/{client_id}")
async def update_client(
    org_id: uuid.UUID,
    client_id: uuid.UUID,
    body: ClientUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> ClientOut:
    return ClientOut.model_validate(
        await directory_service.update_client(session, user.id, org_id, client_id, body.changes())
    )


@router.delete("/{client_id}", status_code=204)
async def delete_client(
    org_id: uuid.UUID, client_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await directory_service.delete_client(session, user.id, org_id, client_id)
    return Response(status_code=204)

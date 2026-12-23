import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.resource import CollectionCreate, CollectionOut, CollectionUpdate
from app.services import resource_service

router = APIRouter(
    prefix="/orgs/{org_id}/collections",
    tags=["collections"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def list_collections(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[CollectionOut]:
    rows = await resource_service.list_collections(session, user.id, org_id)
    return [CollectionOut.model_validate(r) for r in rows]


@router.post("", status_code=201)
async def create_collection(
    org_id: uuid.UUID, body: CollectionCreate, user: CurrentUser, session: SessionDep
) -> CollectionOut:
    return CollectionOut.model_validate(
        await resource_service.create_collection(
            session, user.id, org_id, body.name, body.description, body.workspace_id
        )
    )


@router.patch("/{collection_id}")
async def update_collection(
    org_id: uuid.UUID,
    collection_id: uuid.UUID,
    body: CollectionUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> CollectionOut:
    return CollectionOut.model_validate(
        await resource_service.update_collection(
            session, user.id, org_id, collection_id, body.changes()
        )
    )


@router.delete("/{collection_id}", status_code=204)
async def delete_collection(
    org_id: uuid.UUID, collection_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await resource_service.delete_collection(session, user.id, org_id, collection_id)
    return Response(status_code=204)


@router.put("/{collection_id}/items/{resource_id}", status_code=204)
async def add_item(
    org_id: uuid.UUID,
    collection_id: uuid.UUID,
    resource_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await resource_service.add_to_collection(session, user.id, org_id, collection_id, resource_id)
    return Response(status_code=204)


@router.delete("/{collection_id}/items/{resource_id}", status_code=204)
async def remove_item(
    org_id: uuid.UUID,
    collection_id: uuid.UUID,
    resource_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await resource_service.remove_from_collection(
        session, user.id, org_id, collection_id, resource_id
    )
    return Response(status_code=204)

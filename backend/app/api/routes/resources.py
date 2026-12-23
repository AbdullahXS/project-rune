import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import ValidationError

from app.api.deps import CurrentUser, SessionDep, SettingsDep, StorageDep, default_rate_limit
from app.api.files import file_response, multipart_schema, read_upload
from app.core.errors import AppError
from app.models import Blob, Resource
from app.repositories.resources import Filters
from app.schemas.resource import (
    DuplicateGroup,
    ResourceCreated,
    ResourceKind,
    ResourceMeta,
    ResourceOut,
    ResourcePage,
    ResourceUpdate,
    SignedUrl,
    UsageOut,
)
from app.services import resource_service
from app.services.media import INLINE_MIMES

router = APIRouter(
    prefix="/orgs/{org_id}/resources",
    tags=["resources"],
    dependencies=[Depends(default_rate_limit)],
)


def _fields(row: Resource, blob: Blob) -> dict:
    own = ("id", "workspace_id", "folder_id", "name", "kind", "tags", "description")
    own += ("license", "source_url", "owner_id", "created_at", "updated_at")
    return {
        **{name: getattr(row, name) for name in own},
        "sha256": blob.sha256,
        "mime": blob.mime,
        "bytes": blob.bytes,
        "width": blob.width,
        "height": blob.height,
        "has_thumbnail": blob.thumb_key is not None,
    }


async def _outs(
    session: SessionDep,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    pairs: list[tuple[Resource, Blob]],
) -> list[ResourceOut]:
    collections = await resource_service.collections_of(
        session, user_id, org_id, [row.id for row, _ in pairs]
    )
    return [
        ResourceOut(**_fields(row, blob), collections=collections.get(row.id, []))
        for row, blob in pairs
    ]


@router.get("")
async def search_resources(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    q: Annotated[str | None, Query(max_length=200)] = None,
    kind: ResourceKind | None = None,
    tag: Annotated[list[str] | None, Query(max_length=30)] = None,
    folder_id: uuid.UUID | None = None,
    workspace_id: uuid.UUID | None = None,
    collection_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> ResourcePage:
    filters = Filters(
        text=q,
        kind=kind,
        tags=tuple(t.strip().lower() for t in tag or []),
        folder_id=folder_id,
        workspace_id=workspace_id,
        collection_id=collection_id,
    )
    rows, next_cursor = await resource_service.search_resources(
        session, user.id, org_id, filters, limit, cursor
    )
    return ResourcePage(items=await _outs(session, user.id, org_id, rows), next_cursor=next_cursor)


@router.post(
    "",
    status_code=201,
    openapi_extra=multipart_schema(tuple(ResourceMeta.model_fields)),
)
async def create_resource(
    org_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    storage: StorageDep,
) -> ResourceCreated:
    data, filename, fields = await read_upload(request, settings)
    try:
        meta = ResourceMeta.model_validate({k: v for k, v in fields.items() if v != ""})
    except ValidationError as exc:
        raise AppError(422, "validation_error", "Request validation failed") from exc
    values = meta.model_dump()
    values["name"] = (meta.name.strip() or filename.strip() or "Untitled")[:200]
    row, blob, twins = await resource_service.create_resource(
        session, storage, user.id, org_id, data, **values
    )
    return ResourceCreated(**_fields(row, blob), duplicate_of=twins)


@router.get("/duplicates")
async def list_duplicates(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[DuplicateGroup]:
    groups = await resource_service.duplicates(session, user.id, org_id)
    return [
        DuplicateGroup(sha256=sha, items=await _outs(session, user.id, org_id, rows))
        for sha, rows in groups
    ]


@router.get("/{resource_id}")
async def get_resource(
    org_id: uuid.UUID, resource_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ResourceOut:
    pair = await resource_service.get_resource(session, user.id, org_id, resource_id)
    return (await _outs(session, user.id, org_id, [pair]))[0]


@router.patch("/{resource_id}")
async def update_resource(
    org_id: uuid.UUID,
    resource_id: uuid.UUID,
    body: ResourceUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> ResourceOut:
    row, blob = await resource_service.update_resource(
        session, user.id, org_id, resource_id, body.changes()
    )
    return (await _outs(session, user.id, org_id, [(row, blob)]))[0]


@router.delete("/{resource_id}", status_code=204)
async def delete_resource(
    org_id: uuid.UUID, resource_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await resource_service.delete_resource(session, user.id, org_id, resource_id)
    return Response(status_code=204)


@router.get("/{resource_id}/download", response_class=Response)
async def download_resource(
    org_id: uuid.UUID,
    resource_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> Response:
    row, blob = await resource_service.get_resource(session, user.id, org_id, resource_id)
    return file_response(await storage.get(blob.storage_key), blob.mime, row.name, attachment=True)


@router.get("/{resource_id}/thumbnail", response_class=Response)
async def resource_thumbnail(
    org_id: uuid.UUID,
    resource_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> Response:
    _, blob = await resource_service.get_resource(session, user.id, org_id, resource_id)
    if blob.thumb_key is None:
        raise AppError(404, "not_found", "No thumbnail for this file type")
    return file_response(await storage.get(blob.thumb_key), "image/webp", "thumbnail.webp")


@router.get("/{resource_id}/download-url")
async def resource_download_url(
    org_id: uuid.UUID,
    resource_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    storage: StorageDep,
) -> SignedUrl:
    row, blob = await resource_service.get_resource(session, user.id, org_id, resource_id)
    ttl = settings.signed_url_ttl_seconds
    url = await storage.signed_url(
        blob.storage_key,
        mime=blob.mime,
        filename=row.name,
        attachment=blob.mime not in INLINE_MIMES,
        ttl=ttl,
    )
    return SignedUrl(url=url, expires_in=ttl)


@router.get("/{resource_id}/usage")
async def resource_usage(
    org_id: uuid.UUID, resource_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[UsageOut]:
    rows = await resource_service.resource_usage(session, user.id, org_id, resource_id)
    return [UsageOut.model_validate(r) for r in rows]

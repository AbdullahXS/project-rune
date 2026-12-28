import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from pydantic import ValidationError

from app.api.deps import CurrentUser, SessionDep, SettingsDep, StorageDep, default_rate_limit
from app.api.files import file_response, multipart_schema, read_upload, stream_attachment
from app.core.errors import AppError
from app.schemas.delivery import (
    DeliveryCreate,
    DeliveryDetail,
    DeliveryOut,
    DeliveryPage,
    DeliveryUpdate,
    FoundFile,
    IntendedIn,
    ItemMeta,
    ItemOut,
    SendIn,
    SentOut,
    SourceOut,
)
from app.services import delivery_service, file_lookup

router = APIRouter(
    prefix="/orgs/{org_id}/deliveries",
    tags=["deliveries"],
    dependencies=[Depends(default_rate_limit)],
)


def _detail(data: dict[str, Any]) -> DeliveryDetail:
    return DeliveryDetail.model_validate(data, from_attributes=True)


@router.post("", status_code=201)
async def create_delivery(
    org_id: uuid.UUID, body: DeliveryCreate, user: CurrentUser, session: SessionDep
) -> DeliveryOut:
    return DeliveryOut.model_validate(
        await delivery_service.create_delivery(session, user.id, org_id, body.model_dump())
    )


@router.get("")
async def list_deliveries(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    status: str | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> DeliveryPage:
    rows, next_cursor = await delivery_service.list_deliveries(
        session, user.id, org_id, status, limit, cursor
    )
    return DeliveryPage(
        items=[DeliveryOut.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.get("/by-hash/{sha256}")
async def find_file(
    org_id: uuid.UUID,
    sha256: Annotated[str, Path(pattern="^[0-9a-f]{64}$")],
    user: CurrentUser,
    session: SessionDep,
) -> list[FoundFile]:
    """Which delivered file this is. The file is hashed on the device and never sent here."""
    rows = await file_lookup.find(session, user.id, org_id, sha256)
    return [FoundFile.model_validate(r) for r in rows]


@router.get("/{delivery_id}")
async def get_delivery(
    org_id: uuid.UUID, delivery_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> DeliveryDetail:
    return _detail(await delivery_service.get_delivery(session, user.id, org_id, delivery_id))


@router.patch("/{delivery_id}")
async def update_delivery(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    body: DeliveryUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> DeliveryOut:
    return DeliveryOut.model_validate(
        await delivery_service.update_delivery(
            session, user.id, org_id, delivery_id, body.changes()
        )
    )


@router.delete("/{delivery_id}", status_code=204)
async def delete_delivery(
    org_id: uuid.UUID, delivery_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await delivery_service.delete_delivery(session, user.id, org_id, delivery_id)
    return Response(status_code=204)


@router.post(
    "/{delivery_id}/items",
    status_code=201,
    openapi_extra=multipart_schema(
        (
            "name",
            "project_id",
            "review_id",
            "width",
            "height",
            "page_id",
            "scale",
            "export",
            "from_item_id",
        )
    ),
)
async def add_item(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
) -> ItemOut:
    data, filename, fields = await read_upload(request, settings)
    try:
        meta = ItemMeta.model_validate({k: v for k, v in fields.items() if v != ""})
    except ValidationError as exc:
        raise AppError(422, "validation_error", "Request validation failed") from exc
    return ItemOut.model_validate(
        await delivery_service.add_item(
            session,
            storage,
            user.id,
            org_id,
            delivery_id,
            data,
            filename,
            meta.model_dump(),
        )
    )


@router.delete("/{delivery_id}/items/{item_id}", status_code=204)
async def remove_item(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await delivery_service.remove_item(session, user.id, org_id, delivery_id, item_id)
    return Response(status_code=204)


@router.put("/{delivery_id}/items/{item_id}/intended", status_code=204)
async def set_intended(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    body: IntendedIn,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await delivery_service.set_intended(
        session, user.id, org_id, delivery_id, item_id, body.intended
    )
    return Response(status_code=204)


@router.get("/{delivery_id}/items/{item_id}/download", response_class=Response)
async def download_item(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> Response:
    data, mime, filename = await delivery_service.download_item(
        session, storage, user.id, org_id, delivery_id, item_id
    )
    return file_response(data, mime, filename, attachment=True)


@router.get("/{delivery_id}/items/{item_id}/source")
async def item_source(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> SourceOut:
    return SourceOut.model_validate(
        await delivery_service.item_source(session, user.id, org_id, delivery_id, item_id)
    )


@router.get("/{delivery_id}/archive", response_class=Response)
async def download_archive(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> Response:
    key, filename = await delivery_service.staff_archive(session, user.id, org_id, delivery_id)
    return stream_attachment(storage.stream(key), "application/zip", filename)


@router.post("/{delivery_id}/ready")
async def mark_ready(
    org_id: uuid.UUID, delivery_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> DeliveryDetail:
    return _detail(await delivery_service.mark_ready(session, user.id, org_id, delivery_id))


@router.post("/{delivery_id}/send")
async def send_delivery(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    body: SendIn,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> SentOut:
    delivery, links = await delivery_service.send(
        session,
        settings,
        user.id,
        org_id,
        delivery_id,
        [r.model_dump() for r in body.recipients],
        body.override_reason,
        body.link_expires_in_days,
        body.old_links,
    )
    return SentOut(**DeliveryOut.model_validate(delivery).model_dump(), links=links)

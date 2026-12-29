import uuid
from datetime import date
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
    FoundDelivered,
    FoundDeliveredPage,
    FoundFile,
    IntendedIn,
    ItemFromUpload,
    ItemMeta,
    ItemOut,
    Outdated,
    ReissueIn,
    SendIn,
    SendTogetherIn,
    SentOut,
    SourceOut,
)
from app.services import (
    delivery_reissue,
    delivery_search,
    delivery_service,
    file_lookup,
    upload_service,
)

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


@router.get("/files")
async def find_delivered(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    q: Annotated[str | None, Query(max_length=200)] = None,
    colour: Annotated[str | None, Query(max_length=9)] = None,
    font: Annotated[str | None, Query(max_length=100)] = None,
    picture: Annotated[str | None, Query(pattern="^[0-9a-f]{64}$")] = None,
    client_id: uuid.UUID | None = None,
    workspace_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    recipient: Annotated[str | None, Query(max_length=320)] = None,
    since: date | None = None,
    until: date | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> FoundDeliveredPage:
    """Every file ever sent that fits all of what is given. `picture` is the hash of a picture
    used in it; `colour` also finds colours nobody could tell from it."""
    rows, next_cursor = await delivery_search.find(
        session,
        user.id,
        org_id,
        text=q,
        colour=colour,
        font=font,
        picture=picture,
        client_id=client_id,
        workspace_id=workspace_id,
        project_id=project_id,
        recipient=recipient,
        since=since,
        until=until,
        limit=limit,
        cursor=cursor,
    )
    return FoundDeliveredPage(
        items=[FoundDelivered.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.get("/outdated")
async def outdated_files(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    project_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
) -> Outdated:
    """Sent files that show something their design no longer does."""
    return Outdated.model_validate(
        await delivery_search.outdated(session, user.id, org_id, project_id, limit)
    )


@router.post("/reissue", status_code=201)
async def reissue(
    org_id: uuid.UUID, body: ReissueIn, user: CurrentUser, session: SessionDep
) -> list[DeliveryDetail]:
    """One draft for each delivery the files were sent with. Upload each new file with
    `renews_item_id`; the other files are carried over."""
    return [
        _detail(d) for d in await delivery_reissue.start(session, user.id, org_id, body.item_ids)
    ]


@router.post("/send-together")
async def send_together(
    org_id: uuid.UUID,
    body: SendTogetherIn,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> list[SentOut]:
    """Several deliveries in one go: all of them are sent, or none."""
    sent = await delivery_reissue.send_together(
        session,
        settings,
        user.id,
        org_id,
        body.delivery_ids,
        override_reason=body.override_reason,
        expires_in_days=body.link_expires_in_days,
        old_links=body.old_links,
        same_recipients=body.same_recipients,
    )
    return [
        SentOut(**DeliveryOut.model_validate(delivery).model_dump(), links=links)
        for delivery, links in sent
    ]


@router.delete("/{delivery_id}/renewals/{item_id}")
async def leave_out(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> DeliveryDetail:
    """The new version goes without this file of the earlier one after all."""
    return _detail(await delivery_reissue.leave_out(session, user.id, org_id, delivery_id, item_id))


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
            "page_ids",
            "composition_id",
            "scale",
            "export",
            "from_item_id",
            "renews_item_id",
            "revision",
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


@router.post("/{delivery_id}/items/from-upload", status_code=201)
async def add_item_from_upload(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    body: ItemFromUpload,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
) -> ItemOut:
    """For a film, a print file or any other file that arrived in pieces (`/uploads`)."""
    async with upload_service.whole(
        session, storage, settings, user.id, org_id, body.upload_id, deliverable=True
    ) as found:
        out = ItemOut.model_validate(
            await delivery_service.add_item(
                session,
                storage,
                user.id,
                org_id,
                delivery_id,
                found.file,
                found.name,
                body.model_dump(exclude={"upload_id"}),
            )
        )
    return out


@router.put(
    "/{delivery_id}/items/{item_id}/preview",
    status_code=204,
    openapi_extra=multipart_schema(),
)
async def set_item_preview(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
) -> Response:
    """A picture of a file the server cannot draw: a PDF, a film, slides."""
    data, _, _ = await read_upload(request, settings)
    await delivery_service.set_preview(
        session, storage, user.id, org_id, delivery_id, item_id, data
    )
    return Response(status_code=204)


@router.get("/{delivery_id}/items/{item_id}/preview", response_class=Response)
async def item_preview(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> Response:
    data = await delivery_service.item_preview(
        session, storage, user.id, org_id, delivery_id, item_id
    )
    return file_response(data, "image/webp", "preview.webp")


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
    blob, filename = await delivery_service.download_item(
        session, user.id, org_id, delivery_id, item_id
    )
    return stream_attachment(storage.stream(blob.storage_key), blob.mime, filename, blob.bytes)


@router.get("/{delivery_id}/items/{item_id}/source")
async def item_source(
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    today: bool = False,
) -> SourceOut:
    """With `today`, the design as it is now instead of as it was sent."""
    return SourceOut.model_validate(
        await delivery_service.item_source(session, user.id, org_id, delivery_id, item_id, today)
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

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, StorageDep, default_rate_limit
from app.api.files import file_response, multipart_schema, read_upload, stream_attachment
from app.schemas.resource import AssetOut
from app.services import asset_service

router = APIRouter(
    prefix="/projects/{project_id}/assets",
    tags=["assets"],
    dependencies=[Depends(default_rate_limit)],
)

Sha256 = Annotated[str, Path(pattern=r"^[0-9a-f]{64}$")]


@router.post("", status_code=201, openapi_extra=multipart_schema())
async def upload_asset(
    project_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    storage: StorageDep,
) -> AssetOut:
    data, _, _ = await read_upload(request, settings)
    blob = await asset_service.upload_project_asset(session, storage, user.id, project_id, data)
    return AssetOut(
        sha256=blob.sha256,
        mime=blob.mime,
        bytes=blob.bytes,
        width=blob.width,
        height=blob.height,
        key=blob.storage_key,
    )


@router.get("/{sha256}", response_class=Response)
async def get_asset(
    project_id: uuid.UUID,
    sha256: Sha256,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    storage: StorageDep,
) -> Response:
    blob = await asset_service.get_project_asset(session, user.id, project_id, sha256)
    if blob.bytes > settings.max_upload_bytes:  # a film from the library
        return stream_attachment(storage.stream(blob.storage_key), blob.mime, sha256, blob.bytes)
    return file_response(await storage.get(blob.storage_key), blob.mime, sha256)

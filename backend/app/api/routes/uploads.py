"""Large files in pieces; see `services/upload_service.py`."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, StorageDep, default_rate_limit
from app.core.errors import AppError
from app.schemas.upload import UploadBegin, UploadOut
from app.services import upload_service

router = APIRouter(
    prefix="/orgs/{org_id}/uploads", tags=["uploads"], dependencies=[Depends(default_rate_limit)]
)


@router.post("", status_code=201)
async def begin_upload(
    org_id: uuid.UUID,
    body: UploadBegin,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> UploadOut:
    """Then PUT each piece, and name the upload where the file is wanted."""
    return UploadOut.model_validate(
        await upload_service.begin(
            session, settings, user.id, org_id, body.name, body.bytes, body.sha256
        )
    )


@router.get("/{upload_id}")
async def upload_status(
    org_id: uuid.UUID, upload_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> UploadOut:
    return UploadOut.model_validate(
        await upload_service.status(session, user.id, org_id, upload_id)
    )


@router.put(
    "/{upload_id}/parts/{number}",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/octet-stream": {"schema": {"type": "string"}}},
        }
    },
)
async def upload_part(
    org_id: uuid.UUID,
    upload_id: uuid.UUID,
    number: Annotated[int, Path(ge=0, le=99_999)],
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> UploadOut:
    size = await upload_service.expected(session, user.id, org_id, upload_id, number)
    await session.commit()  # no connection is held while it arrives
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > size:
            raise AppError(422, "wrong_size", "This piece does not have the expected size")
    return UploadOut.model_validate(
        await upload_service.add_part(
            session, storage, user.id, org_id, upload_id, number, bytes(data)
        )
    )


@router.delete("/{upload_id}", status_code=204)
async def cancel_upload(
    org_id: uuid.UUID, upload_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await upload_service.cancel(session, user.id, org_id, upload_id)
    return Response(status_code=204)

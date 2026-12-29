"""GET /files/{key}: local-storage downloads authorised by an expiring HMAC, not a session."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response

from app.api.deps import StorageDep, default_rate_limit
from app.api.files import file_response, ranged_response
from app.core.errors import AppError
from app.storage import LocalStorage

router = APIRouter(prefix="/files", tags=["files"], dependencies=[Depends(default_rate_limit)])


@router.get("/{key:path}", response_class=Response)
async def download_file(
    key: str,
    mime: str,
    name: str,
    dl: int,
    exp: int,
    sig: str,
    storage: StorageDep,
    span: Annotated[str | None, Header(alias="Range", max_length=100)] = None,
) -> Response:
    # S3 deployments serve presigned URLs directly, so this route does nothing there.
    if not isinstance(storage, LocalStorage) or not storage.verify(
        key, mime, name, bool(dl), exp, sig
    ):
        raise AppError(404, "not_found", "Link is invalid or has expired")
    if mime.startswith(("video/", "audio/")):
        size = await storage.size(key)
        if size is None:
            raise AppError(404, "not_found", "File not found")
        return ranged_response(storage, key, size, mime, name, span)
    try:
        data = await storage.get(key)
    except (FileNotFoundError, ValueError) as exc:
        raise AppError(404, "not_found", "File not found") from exc
    return file_response(data, mime, name, attachment=bool(dl))

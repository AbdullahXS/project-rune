"""GET /files/{key}: local-storage downloads authorised by an expiring HMAC, not a session."""

from fastapi import APIRouter, Depends, Response

from app.api.deps import StorageDep, default_rate_limit
from app.api.files import file_response
from app.core.errors import AppError
from app.storage import LocalStorage

router = APIRouter(prefix="/files", tags=["files"], dependencies=[Depends(default_rate_limit)])


@router.get("/{key:path}", response_class=Response)
async def download_file(
    key: str, mime: str, name: str, dl: int, exp: int, sig: str, storage: StorageDep
) -> Response:
    # S3 deployments serve presigned URLs directly, so this route does nothing there.
    if not isinstance(storage, LocalStorage) or not storage.verify(
        key, mime, name, bool(dl), exp, sig
    ):
        raise AppError(404, "not_found", "Link is invalid or has expired")
    try:
        data = await storage.get(key)
    except (FileNotFoundError, ValueError) as exc:
        raise AppError(404, "not_found", "File not found") from exc
    return file_response(data, mime, name, attachment=bool(dl))

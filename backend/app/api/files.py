"""Multipart uploads with a hard cap, and safe file responses."""

from collections.abc import AsyncIterator

from fastapi import Request, Response
from fastapi.responses import StreamingResponse
from starlette.datastructures import FormData, UploadFile
from starlette.formparsers import MultiPartException

from app.core.config import Settings
from app.core.errors import AppError
from app.services.media import INLINE_MIMES
from app.storage.base import Storage, content_disposition

MULTIPART_OVERHEAD = 64 * 1024


def multipart_schema(extra: tuple[str, ...] = ()) -> dict:
    """The body is read by hand (to cap it while streaming), so describe it for OpenAPI."""
    properties = {"file": {"type": "string", "format": "binary"}}
    properties.update({name: {"type": "string"} for name in extra})
    schema = {"type": "object", "required": ["file"], "properties": properties}
    return {
        "requestBody": {"required": True, "content": {"multipart/form-data": {"schema": schema}}}
    }


def _too_large() -> AppError:
    return AppError(413, "payload_too_large", "The file is too large")


async def read_upload(request: Request, settings: Settings) -> tuple[bytes, str, dict[str, str]]:
    """Returns (file bytes, client filename, other fields). The filename is a label only."""
    if not request.headers.get("content-type", "").startswith("multipart/form-data"):
        raise AppError(415, "unsupported_media_type", "Send multipart/form-data")
    limit = settings.max_upload_bytes + MULTIPART_OVERHEAD
    total = 0
    receive = request.receive

    async def capped():
        nonlocal total
        message = await receive()
        total += len(message.get("body", b""))
        if total > limit:
            raise _too_large()
        return message

    try:
        form: FormData = await Request(request.scope, capped).form(max_files=1, max_fields=20)
    except (MultiPartException, KeyError, ValueError) as exc:
        raise AppError(422, "invalid_upload", "Malformed multipart body") from exc
    except Exception as exc:
        # Starlette wraps errors raised while streaming into its own HTTPException.
        if total > limit:
            raise _too_large() from exc
        raise
    try:
        upload = form.get("file")
        if not isinstance(upload, UploadFile):
            raise AppError(422, "invalid_upload", "A `file` part is required")
        data = await upload.read(settings.max_upload_bytes + 1)
        if len(data) > settings.max_upload_bytes:
            raise _too_large()
        fields = {k: v for k, v in form.items() if isinstance(v, str)}
        return data, upload.filename or "", fields
    finally:
        await form.close()


def file_response(data: bytes, mime: str, filename: str, *, attachment: bool = False) -> Response:
    """SVG and PDF are never inline from the API origin; nothing here may run as a page."""
    attachment = attachment or mime not in INLINE_MIMES
    return Response(
        content=data,
        media_type=mime,
        headers={
            "Content-Disposition": content_disposition(filename, attachment),
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, max-age=3600",
        },
    )


def wanted_range(header: str | None, size: int) -> tuple[int, int] | None:
    """(first, last) byte of a single range; None: the whole file. Players ask for these when
    somebody jumps to a place in a film."""
    if not header or not header.startswith("bytes=") or "," in header or size == 0:
        return None
    first, dash, last = header[6:].strip().partition("-")
    if not dash or not (first or last) or not (first + last).isdigit():
        return None
    if not first:
        return max(size - int(last), 0), size - 1
    start, end = int(first), min(int(last), size - 1) if last else size - 1
    if start >= size or end < start:
        raise AppError(
            416,
            "bad_range",
            "That part is not in the file",
            headers={"Content-Range": f"bytes */{size}"},
        )
    return start, end


def ranged_response(
    storage: Storage,
    key: str,
    size: int,
    mime: str,
    filename: str,
    header: str | None,
    *,
    most: int | None = None,
    inline: bool = False,
) -> Response:
    """A film or sound that is played from here: the whole file or the part asked for.
    `most`: a part is never longer than this; the player asks for the next one."""
    part = wanted_range(header, size)
    if part and most:
        part = part[0], min(part[1], part[0] + most - 1)
    start, end = part or (0, size - 1)
    headers = {
        "Content-Disposition": content_disposition(filename, not inline),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=3600",
        "Accept-Ranges": "bytes",
        "Content-Length": str(end - start + 1),
    }
    if part:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingResponse(
        storage.stream(key, start, end),
        status_code=206 if part else 200,
        media_type=mime,
        headers=headers,
    )


def stream_attachment(
    chunks: AsyncIterator[bytes], mime: str, filename: str, size: int | None = None
) -> Response:
    return StreamingResponse(
        chunks,
        media_type=mime,
        headers={
            **({"Content-Length": str(size)} if size is not None else {}),
            "Content-Disposition": content_disposition(filename, True),
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, no-store",
        },
    )

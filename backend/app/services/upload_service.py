"""Large files in pieces, so that a dropped connection costs one piece and not the whole film.

Begin with the size and the hash, send the pieces in any order, repeat those that failed, then
name the upload where the file is wanted. Only who began it can go on with it or use it, and the
file is checked against its hash before anything believes it is complete.
"""

import asyncio
import hashlib
import tempfile
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.models import Upload
from app.repositories import base as repo
from app.repositories import uploads as upload_repo
from app.services import access, asset_service, entitlements, media, queue
from app.storage import Storage, create_storage, part_key

# Below the 8 MB that the proxy lets through in one request (infrastructure/Caddyfile).
PART_BYTES = 7 * 1024 * 1024
KEPT = timedelta(hours=48)
MAX_OPEN = 20
CLEAN = "uploads.clean"


def parts_of(size: int) -> int:
    return (size + PART_BYTES - 1) // PART_BYTES


def view(upload: Upload) -> dict[str, Any]:
    return {
        "id": upload.id,
        "part_bytes": PART_BYTES,
        "parts": parts_of(upload.bytes),
        "received": sorted(upload.received),
        "expires_at": upload.expires_at,
    }


async def begin(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    name: str,
    size: int,
    sha256: str,
) -> dict[str, Any]:
    ctx = await access.authorize_org(session, user_id, org_id)
    if not any(v == "edit" for v in (await access.workspace_levels(session, ctx)).values()):
        access.require_role(ctx, "creator")
    if size > settings.max_large_upload_bytes:
        raise AppError(
            413,
            "payload_too_large",
            "The file is too large",
            {"max": settings.max_large_upload_bytes},
        )
    now = datetime.now(UTC)
    count, waiting = await upload_repo.open_ones(session, org_id, user_id, now)
    if count >= MAX_OPEN:
        raise AppError(429, "too_many_uploads", "Finish the uploads under way first")
    await entitlements.require_room(session, org_id, "storage_bytes", size + waiting)
    return view(
        await repo.add(
            session,
            Upload(
                org_id=org_id,
                user_id=user_id,
                name=name,
                bytes=size,
                sha256=sha256,
                expires_at=now + KEPT,
            ),
        )
    )


async def _mine(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, upload_id: uuid.UUID, **kw: Any
) -> Upload:
    await access.authorize_org(session, user_id, org_id)
    found = await upload_repo.mine(session, org_id, user_id, upload_id, datetime.now(UTC), **kw)
    if found is None:
        raise access.not_found("Upload not found")
    return found


async def status(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, upload_id: uuid.UUID
) -> dict[str, Any]:
    return view(await _mine(session, user_id, org_id, upload_id))


async def expected(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    upload_id: uuid.UUID,
    number: int,
) -> int:
    """How many bytes this piece has."""
    upload = await _mine(session, user_id, org_id, upload_id)
    parts = parts_of(upload.bytes)
    if number >= parts:
        raise access.not_found("Upload not found")
    return PART_BYTES if number < parts - 1 else upload.bytes - PART_BYTES * (parts - 1)


async def add_part(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    upload_id: uuid.UUID,
    number: int,
    data: bytes,
) -> dict[str, Any]:
    if len(data) != await expected(session, user_id, org_id, upload_id, number):
        raise AppError(422, "wrong_size", "This piece does not have the expected size")
    upload = await _mine(session, user_id, org_id, upload_id, for_update=True)
    key = part_key(upload.id, number)
    if number in upload.received:
        await storage.delete(key)  # sent again: the later one counts
    await storage.put(key, data, "application/octet-stream")
    upload.received = sorted({*upload.received, number})
    await session.flush()
    return view(upload)


async def cancel(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, upload_id: uuid.UUID
) -> None:
    await forget(session, await _mine(session, user_id, org_id, upload_id, for_update=True))


async def forget(session: AsyncSession, upload: Upload) -> None:
    """The pieces are removed once this has really been committed."""
    await queue.enqueue(
        session, CLEAN, {"upload_id": str(upload.id), "parts": parts_of(upload.bytes)}
    )
    await repo.delete(session, upload)


@queue.handler(CLEAN)
async def clean_job(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    storage = create_storage(ctx.settings)
    for number in range(int(payload["parts"])):
        await storage.delete(part_key(uuid.UUID(payload["upload_id"]), number))


async def purge(session: AsyncSession, now: datetime) -> None:
    for upload in await upload_repo.expired(session, now):
        await forget(session, upload)


@dataclass(frozen=True)
class Whole:
    file: media.ProcessedFile
    name: str


async def _assemble(storage: Storage, upload_id: uuid.UUID, parts: int, target: Path) -> str:
    digest = hashlib.sha256()
    with target.open("wb") as out:

        def write(chunk: bytes) -> None:
            out.write(chunk)
            digest.update(chunk)

        for number in range(parts):
            async for chunk in storage.stream(part_key(upload_id, number)):
                await asyncio.to_thread(write, chunk)
    return digest.hexdigest()


@asynccontextmanager
async def whole(
    session: AsyncSession,
    storage: Storage,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    upload_id: uuid.UUID,
    *,
    deliverable: bool = False,
    archive: bool = False,
) -> AsyncIterator[Whole]:
    """The complete, checked file. Use it inside; afterwards the pieces are given up. `archive`:
    a ZIP file the caller takes apart and checks itself."""
    upload = await _mine(session, user_id, org_id, upload_id)
    parts, size, sha256, name = parts_of(upload.bytes), upload.bytes, upload.sha256, upload.name
    if len(set(upload.received)) != parts:
        raise AppError(
            409, "upload_incomplete", "Some pieces are missing", {"received": upload.received}
        )
    await session.commit()  # no connection is held while the file is put together
    with tempfile.TemporaryDirectory(prefix="rune-upload-") as folder:
        path = Path(folder) / "file"
        try:
            found = await _assemble(storage, upload_id, parts, path)
        except FileNotFoundError as exc:  # used or given up in the meantime
            raise access.not_found("Upload not found") from exc
        if found != sha256:
            raise AppError(422, "wrong_hash", "The file arrived damaged; upload it again")
        if archive:
            file = media.ProcessedFile(b"", "application/zip", sha256, path=path)
        elif size <= settings.max_upload_bytes:
            data = await asyncio.to_thread(path.read_bytes)
            file = await asset_service.process_upload(
                data, filename=name, deliverable=deliverable, library=True
            )
        else:
            file = await asyncio.to_thread(
                media.process_large, path, size, sha256, filename=name, deliverable=deliverable
            )
        yield Whole(file, name)
    await forget(session, await _mine(session, user_id, org_id, upload_id, for_update=True))

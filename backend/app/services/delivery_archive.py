"""Worker job: build the delivery ZIP on disk, one member at a time."""

import asyncio
import hashlib
import json
import tempfile
import time
import uuid
import zipfile
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from app.models import Delivery
from app.repositories import assets as asset_repo
from app.repositories import delivery as delivery_repo
from app.repositories import platform as platform_repo
from app.services import events, live, queue
from app.services.delivery_service import BUILD_ARCHIVE, manifest_text
from app.storage import blob_key, create_storage

# Already compressed.
_STORED = (".png", ".jpg", ".webp", ".avif", ".gif", ".zip", ".rune", ".woff", ".woff2", ".mp4")
_STORED += (".webm", ".mov", ".mkv", ".mp3", ".m4a", ".aac", ".ogg", ".flac", ".pptx", ".docx")


def _how(path: str) -> int:
    # A .rune file keeps its files as they are: Rune reads footage straight out of the package.
    stored = path.endswith(_STORED) or path.startswith("assets/")
    return zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED


def _add(archive: zipfile.ZipFile, path: str, data: bytes) -> None:
    archive.writestr(path, data, _how(path))


async def copy_into(
    archive: zipfile.ZipFile, path: str, size: int, chunks: AsyncIterator[bytes]
) -> None:
    """One stored file, a piece at a time: a film never has to fit in memory."""
    info = zipfile.ZipInfo(path, time.gmtime()[:6])
    info.compress_type = _how(path)
    with archive.open(info, "w", force_zip64=size > 1 << 31) as member:
        async for chunk in chunks:
            await asyncio.to_thread(member.write, chunk)


def _hash(path: Path) -> tuple[str, int]:
    digest, size = hashlib.sha256(), 0
    with path.open("rb") as handle:
        while chunk := handle.read(1 << 20):
            digest.update(chunk)
            size += len(chunk)
    return digest.hexdigest(), size


@queue.handler(BUILD_ARCHIVE)
async def build_archive(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    """Idempotent: a delivery that already has its archive is left alone."""
    storage = create_storage(ctx.settings)
    async with ctx.session_factory() as session, session.begin():
        delivery = await session.get(
            Delivery, uuid.UUID(payload["delivery_id"]), with_for_update=True
        )
        if delivery is None or delivery.archive_blob_id or delivery.status != "sent":
            return
        with tempfile.TemporaryDirectory(prefix="rune-zip-") as folder:
            target = Path(folder) / "delivery.zip"
            with zipfile.ZipFile(target, "w") as archive:
                for item, blob in await delivery_repo.items(session, delivery.id):
                    chunks = storage.stream(blob.storage_key)
                    await copy_into(archive, item.path, blob.bytes, chunks)
                _add(archive, "manifest.json", json.dumps(delivery.manifest, indent=2).encode())
                _add(archive, "manifest.txt", manifest_text(delivery.manifest).encode())
            sha, size = await asyncio.to_thread(_hash, target)
            key = blob_key(org_id=delivery.org_id, user_id=None, sha256=sha)
            await asset_repo.touch(session, delivery.org_id, None, sha)
            await storage.put_file(key, target, "application/zip")
        await asset_repo.insert_blob(
            session,
            org_id=delivery.org_id,
            user_id=None,
            sha256=sha,
            mime="application/zip",
            bytes=size,
            width=None,
            height=None,
            storage_key=key,
            thumb_key=None,
        )
        archive_blob = await asset_repo.get_blob(session, delivery.org_id, None, sha)
        delivery.archive_blob_id = archive_blob.id
        await live.publish(
            session,
            "activity",
            org_id=delivery.org_id,
            workspace_id=delivery.workspace_id,
            object_type="delivery",
            object_id=delivery.id,
        )
        export = await platform_repo.integration(session, delivery.org_id, "s3_export")
        if export is not None and export.enabled:
            await queue.enqueue(session, events.EXPORT_DELIVERY, {"delivery_id": str(delivery.id)})

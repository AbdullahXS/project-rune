"""Take out: everything an organisation has here, in one archive somebody can open without Rune.

Projects are ordinary `.rune` files, the library and deliveries ordinary folders, and the rest
one JSON file per table. Every table of an organisation is either written or named in LEFT_OUT
with a reason; a test compares the two lists with the database. Columns that open something
(hashes of tokens and passwords, sealed secrets) are never written.
"""

import asyncio
import json
import re
import tempfile
import uuid
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Organisation, Takeout
from app.repositories import base as repo
from app.repositories import deleted as deleted_repo
from app.repositories import takeout as takeout_repo
from app.services import access, queue, security_events
from app.services.activity_service import notify
from app.services.delivery_archive import copy_into
from app.services.delivery_service import EXTENSIONS
from app.storage import Storage, create_storage, takeout_key

BUILD = "takeout.build"
KEPT = timedelta(days=7)

LEFT_OUT = {
    "api_keys": "keys are never shown twice",
    "blobs": "the files themselves are in the archive",
    "delivery_contents": "what was found in the delivered files, which are in the archive",
    "idempotency_keys": "bookkeeping of the interface",
    "notifications": "belong to each person, who can export them",
    "oidc_states": "sign-ins under way",
    "play_tickets": "films being watched now",
    "presence": "who is looking at a project now",
    "published_files": "the published pages can be made again from the projects",
    "resource_usages": "worked out from the projects",
    "review_view_files": "drawn from the reviewed projects for clients",
    "review_views": "drawn from the reviewed projects for clients",
    "takeouts": "earlier archives",
    "uploads": "files under way",
    "webhook_deliveries": "a log of calls, kept for 30 days",
}
# No column of an organisation, but people should know.
NO_VERSIONS = "earlier versions of projects (Rune keeps them; open a project to see them)"
SECRET = re.compile(r"(token_hash|passcode_hash|password_hash|state_hash|^secrets?$|_secret$)")
README = """This archive holds everything {name} has in Rune, as of {day}.

projects/     Designs. Open them with Rune: File, Open.
library/      Pictures, fonts and other files of the library.
deliveries/   Every delivered file, as it was sent.
reviews/      The films people were asked to watch, by round.
data/         Everything else as JSON: members, clients, jobs, reviews with comments, requests,
              activity, the security log. One file for each kind.

Not in here: {left_out}.
"""


async def ask(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> Takeout:
    await access.authorize_org(session, user_id, org_id, "owner")
    if any(t.status == "waiting" for t in await deleted_repo.takeouts_of(session, org_id)):
        raise AppError(409, "takeout_waiting", "An archive is being made already")
    row = await repo.add(session, Takeout(org_id=org_id, requested_by=user_id))
    await security_events.record(session, org_id, user_id, "takeout.asked", "takeout", row.id)
    await queue.enqueue(session, BUILD, {"takeout_id": str(row.id)}, max_attempts=3)
    return row


async def listing(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> list[Takeout]:
    await access.authorize_org(session, user_id, org_id, "owner")
    return await deleted_repo.takeouts_of(session, org_id)


async def _one(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, takeout_id: uuid.UUID
) -> Takeout:
    await access.authorize_org(session, user_id, org_id, "owner")
    row = await repo.get_in_org(session, Takeout, org_id, takeout_id)
    if row is None:
        raise access.not_found("Archive not found")
    return row


async def download(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, takeout_id: uuid.UUID
) -> tuple[Takeout, str]:
    row = await _one(session, user_id, org_id, takeout_id)
    if row.status != "ready":
        raise AppError(409, "takeout_not_ready", "The archive is not ready")
    await security_events.record(session, org_id, user_id, "takeout.downloaded", "takeout", row.id)
    return row, f"rune-archive-{row.created_at:%Y-%m-%d}.zip"


async def remove(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    takeout_id: uuid.UUID,
) -> None:
    row = await _one(session, user_id, org_id, takeout_id)
    await storage.delete(takeout_key(row.id))
    await repo.delete(session, row)


async def purge(session: AsyncSession, storage: Storage, now: datetime) -> None:
    for row in await deleted_repo.expired_takeouts(session, now):
        await storage.delete(takeout_key(row.id))
        await repo.delete(session, row)


# Building


def _plain(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


class _Names:
    """Names people gave, made safe for every file system and never twice the same."""

    def __init__(self) -> None:
        self.used: set[str] = set()

    def of(self, folder: str, name: str, suffix: str = "") -> str:
        cleaned = re.sub(r'[\x00-\x1f<>:"/\\|?*]+', " ", name).strip(" .")[:80] or "Untitled"
        stem, dot, ending = cleaned.rpartition(".")
        if not suffix and dot and stem and len(ending) <= 5:
            cleaned, suffix = stem, f".{ending}"
        path, n = f"{folder}/{cleaned}{suffix}", 2
        while path.lower() in self.used:
            path, n = f"{folder}/{cleaned} ({n}){suffix}", n + 1
        self.used.add(path.lower())
        return path


async def _write(
    session: AsyncSession, storage: Storage, archive: zipfile.ZipFile, org: Organisation
) -> None:
    names = _Names()
    workspaces = await takeout_repo.workspace_names(session, org.id)
    left_out = "; ".join(f"{t.replace('_', ' ')} ({why})" for t, why in sorted(LEFT_OUT.items()))
    left_out = f"{NO_VERSIONS}; {left_out}"
    text = README.format(name=org.name, day=f"{datetime.now(UTC):%d %B %Y}", left_out=left_out)
    archive.writestr("README.txt", text)

    async for project in takeout_repo.projects(session, org.id):
        folder = names.of("projects", workspaces.get(project.workspace_id, "Other"))
        names.used.discard(folder.lower())  # one folder for all projects of a workspace
        path = names.of(folder, project.name, ".rune")
        with tempfile.TemporaryFile() as packed:
            with zipfile.ZipFile(packed, "w") as rune:
                manifest = json.dumps({"format": "rune-package", "version": 1})
                rune.writestr("manifest.json", manifest, zipfile.ZIP_DEFLATED)
                body = json.dumps(project.document, ensure_ascii=False, separators=(",", ":"))
                rune.writestr("document.json", body, zipfile.ZIP_DEFLATED)
                for sha, size, key in await takeout_repo.files_of(session, project):
                    await copy_into(rune, f"assets/{sha}", size, storage.stream(key))
            packed.seek(0)
            info = zipfile.ZipInfo(path, datetime.now(UTC).timetuple()[:6])
            with archive.open(info, "w", force_zip64=True) as member:
                while chunk := await asyncio.to_thread(packed.read, 1 << 20):
                    await asyncio.to_thread(member.write, chunk)

    async for resource, blob in takeout_repo.library(session, org.id):
        known = EXTENSIONS.get(blob.mime)
        ending = f".{known}" if known and not Path(resource.name).suffix else ""
        path = names.of("library", resource.name, ending)
        await copy_into(archive, path, blob.bytes, storage.stream(blob.storage_key))

    async for delivery, item, blob in takeout_repo.delivered(session, org.id):
        folder = f"{delivery.created_at:%Y-%m-%d} {delivery.title}"
        path = names.of(f"deliveries/{names_safe(folder)}", item.path.replace("/", " - "))
        await copy_into(archive, path, blob.bytes, storage.stream(blob.storage_key))

    async for review, film, blob in takeout_repo.films(session, org.id):
        folder = f"{review.created_at:%Y-%m-%d} {review.title}, round {review.round}"
        ending = f".{EXTENSIONS.get(blob.mime, 'mp4')}"
        path = names.of(f"reviews/{names_safe(folder)}", film.name, ending)
        await copy_into(archive, path, blob.bytes, storage.stream(blob.storage_key))

    people = await takeout_repo.people(session, org.id)
    archive.writestr("data/people.json", json.dumps(people, indent=1, default=_plain))
    for table in takeout_repo.tables(set(LEFT_OUT)):
        columns = [c for c in table.columns if not SECRET.search(c.name) and c.name != "document"]
        with archive.open(f"data/{table.name}.json", "w", force_zip64=True) as out:
            first = True
            async for row in takeout_repo.rows(session, org.id, table, columns):
                line = json.dumps(dict(row), ensure_ascii=False, default=_plain)
                out.write(("[\n" if first else ",\n").encode() + line.encode())
                first = False
            out.write(b"[]\n" if first else b"\n]\n")


def names_safe(folder: str) -> str:
    return _Names().of("x", folder, " ").removeprefix("x/").strip()


@queue.handler(BUILD)
async def build(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    storage = create_storage(ctx.settings)
    takeout_id = uuid.UUID(payload["takeout_id"])
    async with ctx.session_factory() as session:
        row = await session.get(Takeout, takeout_id)
        org = await session.get(Organisation, row.org_id) if row else None
        if row is None or row.status != "waiting" or org is None or org.deleted_at:
            return
        org_id, asked_by, name = org.id, row.requested_by, org.name
        failed = False
        with tempfile.TemporaryDirectory(prefix="rune-takeout-") as folder:
            target = Path(folder) / "archive.zip"
            try:
                with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
                    await _write(session, storage, archive, org)
            except FileNotFoundError:  # a file is missing from the store: say so, do not retry
                failed = True
            size = target.stat().st_size
            if not failed:
                await storage.delete(takeout_key(takeout_id))
                await storage.put_file(takeout_key(takeout_id), target, "application/zip")
        await session.rollback()
    async with ctx.session_factory() as session, session.begin():
        session.info["settings"] = ctx.settings
        row = await session.get(Takeout, takeout_id, with_for_update=True)
        if row is None:  # removed meanwhile
            await storage.delete(takeout_key(takeout_id))
            return
        now = datetime.now(UTC)
        row.status, row.bytes = ("failed", 0) if failed else ("ready", size)
        row.finished_at, row.expires_at = now, now + KEPT
        if asked_by is not None:
            await notify(
                session,
                user_ids=[asked_by],
                org_id=org_id,
                kind="takeout.failed" if failed else "takeout.ready",
                title=f"The archive of {name} {'could not be made' if failed else 'is ready'}",
                object_type="takeout",
                object_id=takeout_id,
            )

"""Delivery centre: draft -> ready -> sent. A sent delivery never changes.

"Approved" is only ever stated when the claimed review is approved *and* the project still has
exactly the content that was approved, both when the file was added and when it is sent.
"""

import asyncio
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.hashing import content_hash
from app.models import (
    Blob,
    Delivery,
    DeliveryContent,
    DeliveryEvent,
    DeliveryItem,
    Job,
    Preset,
    Project,
    Review,
)
from app.repositories import base as repo
from app.repositories import delivery as delivery_repo
from app.repositories import production as production_repo
from app.repositories import review as review_repo
from app.repositories import snapshots as snapshot_repo
from app.services import (
    access,
    asset_service,
    delivery_licences,
    delivery_reissue,
    job_service,
    link_service,
    media,
    naming,
    queue,
)
from app.services.access import OrgContext
from app.services.activity_service import notify, record_activity
from app.services.delivery_contents import changes, contents_of
from app.services.delivery_materials import material_line, materials_of
from app.services.delivery_scope import Scope
from app.services.pagination import decode_cursor, page
from app.storage import Storage

BUILD_ARCHIVE = "delivery.build_archive"
MAX_ITEMS = 200
MAX_TOTAL_BYTES = 10 * 1024**3
NOT_APPROVED, APPROVED = "not approved", "approved"
EXTENSIONS = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/gif": "gif",
    "image/svg+xml": "svg",
    "application/pdf": "pdf",
    "application/zip": "zip",
    "text/html": "html",
    media.RUNE: "rune",
    media.RUNE_LIBRARY: "runelib",
    "font/woff2": "woff2",
    "font/woff": "woff",
    "font/ttf": "ttf",
    "font/otf": "otf",
    "image/tiff": "tif",
    "image/x-icon": "ico",
    "image/bmp": "bmp",
    "image/vnd.adobe.photoshop": "psd",
    "image/vnd.radiance": "hdr",
    "image/x-exr": "exr",
    "application/postscript": "eps",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/json": "json",
    "application/x-subrip": "srt",
    "application/x-cube": "cube",
    "application/x-rune-mesh": "rmsh",
    "message/rfc822": "eml",
    "model/gltf-binary": "glb",
    "text/plain": "txt",
    "text/markdown": "md",
    "text/csv": "csv",
    "text/vtt": "vtt",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "video/x-matroska": "mkv",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/wav": "wav",
    "audio/ogg": "ogg",
    "audio/flac": "flac",
    "audio/aac": "aac",
}


async def context(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> OrgContext:
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    return ctx


async def delivery_for(
    session: AsyncSession,
    ctx: OrgContext,
    delivery_id: uuid.UUID,
    level: str = "view",
    *,
    for_update: bool = False,
) -> Delivery:
    return await access.authorize_row(
        session,
        ctx,
        Delivery,
        delivery_id,
        level,
        what="Delivery not found",
        for_update=for_update,
    )


async def editable(session: AsyncSession, ctx: OrgContext, delivery_id: uuid.UUID) -> Delivery:
    delivery = await delivery_for(session, ctx, delivery_id, "edit", for_update=True)
    if delivery.status == "sent":
        raise AppError(409, "delivery_sent", "A sent delivery cannot be changed")
    return delivery


async def _log(
    session: AsyncSession, delivery: Delivery, actor_id: uuid.UUID | None, verb: str
) -> None:
    await record_activity(
        session,
        org_id=delivery.org_id,
        actor_id=actor_id,
        verb=verb,
        object_type="delivery",
        object_id=delivery.id,
        workspace_id=delivery.workspace_id,
        meta={"title": delivery.title},
    )


async def create_delivery(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, data: dict[str, Any]
) -> Delivery:
    ctx = await context(session, user_id, org_id)
    await access.authorize_workspace(session, ctx, data["workspace_id"], "edit")
    if data["job_id"] is not None:
        job: Job = await job_service.job_for(session, ctx, data["job_id"])
        if job.workspace_id != data["workspace_id"]:
            raise access.not_found("Job not found")
    if data.get("replaces_id") is not None:
        old = await delivery_for(session, ctx, data["replaces_id"], "edit")
        if old.workspace_id != data["workspace_id"]:
            raise access.not_found("Delivery not found")
        if old.status != "sent":
            raise AppError(409, "not_sent", "Only a sent delivery can have a newer version")
    preset_id = data.pop("preset_id")
    config: dict[str, Any] = {}
    if preset_id is not None:
        preset = await repo.get_in_org(session, Preset, org_id, preset_id)
        if preset is None or preset.kind != "naming":
            raise access.not_found("Preset not found")
        config = preset.config
    pattern = data.pop("naming_pattern") or config.get("naming_pattern") or naming.DEFAULT_PATTERN
    folder = data.pop("folder_pattern")
    if folder is None:
        folder = config.get("folder_pattern", "")
    delivery = await repo.add(
        session,
        Delivery(
            org_id=org_id,
            created_by=user_id,
            naming_pattern=pattern,
            folder_pattern=folder,
            **data,
        ),
    )
    await _log(session, delivery, user_id, "delivery.created")
    return delivery


async def update_delivery(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    values: dict[str, Any],
) -> Delivery:
    ctx = await context(session, user_id, org_id)
    delivery = await editable(session, ctx, delivery_id)
    return await repo.update(session, delivery, {**values, "status": "draft"})


async def delete_delivery(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, delivery_id: uuid.UUID
) -> None:
    ctx = await context(session, user_id, org_id)
    await repo.delete(session, await editable(session, ctx, delivery_id))


async def add_item(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    data: bytes | media.ProcessedFile,
    filename: str,
    meta: dict[str, Any],
) -> dict[str, Any]:
    ctx = await context(session, user_id, org_id)
    delivery = await editable(session, ctx, delivery_id)
    existing = await delivery_repo.items(session, delivery.id)
    if len(existing) >= MAX_ITEMS:
        raise AppError(422, "too_many_items", f"A delivery holds at most {MAX_ITEMS} files")
    source_hash, project_id, review_id = None, meta["project_id"], meta["review_id"]
    document, snapshot_id, recipe = None, None, None
    renews = None
    created: dict[str, Any] = {}
    if meta["renews_item_id"] is not None:
        renews = await _renewed(session, delivery, meta["renews_item_id"])
        project_id, recipe = renews.project_id, dict(renews.recipe or {})
        existing = [(i, b) for i, b in existing if i.renews_id != renews.id]
        created["created_at"] = renews.created_at  # it keeps its place in the list
    elif meta["from_item_id"] is not None:
        old, snapshot = await stored_source(
            session, ctx, delivery.workspace_id, meta["from_item_id"]
        )
        project_id, review_id, source_hash = old.project_id, old.review_id, old.source_hash
        document, snapshot_id, recipe = snapshot.document, snapshot.id, dict(old.recipe or {})
    elif review_id is not None:
        review = await repo.get_in_org(session, Review, org_id, review_id)
        if review is None or review.workspace_id != delivery.workspace_id:
            raise access.not_found("Review not found")
        if project_id not in (None, review.project_id):
            raise AppError(422, "review_mismatch", "That review is of another project")
        project_id = review.project_id
    if project_id is not None and document is None:
        project = await repo.get_in_org(session, Project, org_id, project_id)
        if project is None or project.workspace_id != delivery.workspace_id or project.deleted_at:
            raise access.not_found("Project not found")
        if meta["revision"] not in (None, project.revision):
            raise AppError(409, "design_moved", "The design was changed while the file was made")
        document = project.document
        source_hash = content_hash(document)
        if renews is not None:
            review_id = await delivery_reissue.approved_round(
                session, project.id, org_id, source_hash
            )
    file = (
        data
        if isinstance(data, media.ProcessedFile)
        else await asset_service.process_upload(
            data, filename=filename, deliverable=True, playable=True
        )
    )
    if sum(b.bytes for _, b in existing) + file.bytes > MAX_TOTAL_BYTES:
        raise AppError(413, "delivery_too_large", "The delivery is too large")
    blob = await asset_service.store_blob(session, storage, file, org_id=org_id, user_id=None)
    preview = None
    if (small := await asyncio.to_thread(media.preview_of, file)) is not None:
        preview = await asset_service.store_blob(
            session, storage, small, org_id=org_id, user_id=None
        )
    if document is not None and recipe is None:
        recipe = {
            "format": EXTENSIONS.get(blob.mime, "bin"),
            **_shown(document, meta),
            **({"export": meta["export"]} if meta["export"] else {}),
            "settings": {"scale": meta["scale"]} if meta["scale"] else {},
        }
    if document is not None and snapshot_id is None:
        # Files of one design share its stored copy.
        snapshot_id = next(
            (
                i.snapshot_id
                for i, _ in existing
                if i.project_id == project_id and i.source_hash == source_hash and i.snapshot_id
            ),
            None,
        )
        if snapshot_id is None:
            snap = await snapshot_repo.create(
                session,
                project_id=project_id,
                revision=project.revision,
                label="Delivery",  # guests see versions, but never what a delivery is called
                reason="manual",
                document=document,
                created_by=user_id,
            )
            snapshot_id = snap.id
    stem = filename.rsplit("/", 1)[-1].rsplit("\\", 1)[-1].rsplit(".", 1)[0]
    item = await repo.add(
        session,
        DeliveryItem(
            org_id=org_id,
            delivery_id=delivery.id,
            blob_id=blob.id,
            preview_blob_id=None if preview is None else preview.id,
            original_name=(filename or "file")[:200],
            name=(meta["name"].strip() or (renews.name if renews else stem) or "file")[:120],
            format=EXTENSIONS.get(blob.mime, "bin"),
            width=blob.width or meta["width"],
            height=blob.height or meta["height"],
            project_id=project_id,
            review_id=review_id,
            source_hash=source_hash,
            snapshot_id=snapshot_id,
            recipe=recipe,
            renews_id=None if renews is None else renews.id,
            materials=None
            if document is None
            else materials_of(document, Scope.of(recipe), (recipe or {}).get("export")),
            **created,
        ),
    )
    if document is not None:
        for entry in contents_of(document, Scope.of(recipe)):
            session.add(DeliveryContent(org_id=org_id, item_id=item.id, **entry))
    delivery.status = "draft"
    await session.flush()
    return (await _item_views(session, delivery, [(item, blob)]))[0]


def _shown(document: dict[str, Any], meta: dict[str, Any]) -> dict[str, Any]:
    """The part of the design a file was made from, as far as the design has it."""
    if meta["composition_id"] in (document.get("compositions") or {}):
        return {"compositionId": meta["composition_id"]}
    pages = [p for p in dict.fromkeys(meta["page_ids"]) if p in document["pages"]]
    if pages:
        return {"pageIds": pages}
    return {"pageId": meta["page_id"]} if meta["page_id"] in document["pages"] else {}


async def set_preview(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    data: bytes,
) -> None:
    """The Studio draws what the server cannot: a page of a PDF, a still of a film."""
    ctx = await context(session, user_id, org_id)
    delivery = await editable(session, ctx, delivery_id)
    item = await repo.get_in_org(session, DeliveryItem, org_id, item_id)
    if item is None or item.delivery_id != delivery.id:
        raise access.not_found("Item not found")
    picture = await asset_service.process_upload(data)
    small = await asyncio.to_thread(media.preview_of, picture)
    if small is None:
        raise AppError(422, "invalid_image", "A preview has to be a picture")
    stored = await asset_service.store_blob(session, storage, small, org_id=org_id, user_id=None)
    item.preview_blob_id = stored.id
    await session.flush()


async def preview_file(
    session: AsyncSession, storage: Storage, delivery: Delivery, item_id: uuid.UUID
) -> bytes:
    item = await repo.get_in_org(session, DeliveryItem, delivery.org_id, item_id)
    if item is None or item.delivery_id != delivery.id or item.preview_blob_id is None:
        raise access.not_found("Preview not found")
    blob = await repo.get_in_org(session, Blob, delivery.org_id, item.preview_blob_id)
    if blob is None:
        raise access.not_found("Preview not found")
    return await storage.get(blob.storage_key)


async def item_preview(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
) -> bytes:
    ctx = await context(session, user_id, org_id)
    delivery = await delivery_for(session, ctx, delivery_id)
    return await preview_file(session, storage, delivery, item_id)


async def _renewed(session: AsyncSession, delivery: Delivery, item_id: uuid.UUID) -> DeliveryItem:
    """The sent file this upload is the new version of. An earlier attempt makes way for it."""
    old = await repo.get_in_org(session, DeliveryItem, delivery.org_id, item_id)
    if old is None or old.id not in delivery.renewing or old.delivery_id != delivery.replaces_id:
        raise access.not_found("Item not found")
    await delivery_reissue.design_now(session, delivery, old)
    for item, _ in await delivery_repo.items(session, delivery.id):
        if item.renews_id == old.id:
            await repo.delete(session, item)
    return old


async def remove_item(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
) -> None:
    ctx = await context(session, user_id, org_id)
    delivery = await editable(session, ctx, delivery_id)
    item = await repo.get_in_org(session, DeliveryItem, org_id, item_id)
    if item is None or item.delivery_id != delivery.id:
        raise access.not_found("Item not found")
    await repo.delete(session, item)
    delivery.status = "draft"


# Making a file again


def export_of(item: DeliveryItem) -> str | None:
    """The Studio exporter that made a file; None when it cannot be told."""
    if item.snapshot_id is None or item.project_id is None:
        return None
    named = (item.recipe or {}).get("export")
    plain = {"png": "png", "jpg": "jpeg", "webp": "webp", "svg": "svg", "pdf": "pdf"}
    archives = {"website.zip": "website", "source.zip": "react"}
    return named or plain.get(item.format) or archives.get(item.original_name)


async def stored_source(
    session: AsyncSession, ctx: OrgContext, workspace_id: uuid.UUID, item_id: uuid.UUID
) -> tuple[DeliveryItem, Any]:
    """A sent file of this workspace and the stored design it was made from."""
    item = await repo.get_in_org(session, DeliveryItem, ctx.org_id, item_id)
    if item is None:
        raise access.not_found("Item not found")
    delivery = await delivery_for(session, ctx, item.delivery_id)
    if delivery.workspace_id != workspace_id or delivery.status != "sent":
        raise access.not_found("Item not found")
    project = None
    if item.project_id is not None and item.snapshot_id is not None:
        project = await repo.get_in_org(session, Project, ctx.org_id, item.project_id)
    if project is None or project.workspace_id != workspace_id or project.deleted_at:
        raise AppError(409, "no_source", "The design of this file is no longer there")
    return item, await snapshot_repo.get(session, project.id, item.snapshot_id)


async def item_source(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    today: bool = False,
) -> dict[str, Any]:
    """The design a sent file was made from; with `today`, that design as it is now."""
    ctx = await context(session, user_id, org_id)
    delivery = await delivery_for(session, ctx, delivery_id)
    item, source = await stored_source(session, ctx, delivery.workspace_id, item_id)
    export = export_of(item)
    if item.delivery_id != delivery.id or export is None:
        raise access.not_found("Item not found")
    if today:
        source = await delivery_reissue.design_now(session, delivery, item)
    recipe = item.recipe or {}
    return {
        "document": source.document,
        "revision": source.revision,
        "project_id": item.project_id,
        "export": export,
        "page_id": recipe.get("pageId"),
        "page_ids": recipe.get("pageIds") or [],
        "composition_id": recipe.get("compositionId"),
        "scale": (recipe.get("settings") or {}).get("scale") or 1,
        "name": item.name,
        "width": item.width,
        "height": item.height,
    }


# Names and approval


async def _approval(session: AsyncSession, item: DeliveryItem) -> str:
    if item.carried and item.renews_id is not None:
        # The very file that was sent before, so what was said about it then still holds.
        old = await repo.get_in_org(session, DeliveryItem, item.org_id, item.renews_id)
        return NOT_APPROVED if old is None else old.approval_status or NOT_APPROVED
    if item.review_id is None or item.project_id is None:
        return NOT_APPROVED
    review = await repo.get_in_org(session, Review, item.org_id, item.review_id)
    project = await repo.get_in_org(session, Project, item.org_id, item.project_id)
    if (
        review is None
        or project is None
        or review.status != "approved"
        or review.project_id != project.id
        or item.source_hash != review.content_hash
        or content_hash(project.document) != review.content_hash
    ):
        return NOT_APPROVED
    return APPROVED


async def _paths(
    session: AsyncSession, delivery: Delivery, rows: list[tuple[DeliveryItem, Any]]
) -> list[str]:
    client = await delivery_repo.client_name(session, delivery.workspace_id)
    names = await delivery_repo.project_names(
        session, delivery.org_id, [i.project_id for i, _ in rows if i.project_id]
    )
    versions = [await delivery_repo.items(session, v.id) for v in await _earlier(session, delivery)]
    kept = await _kept_paths(session, delivery, rows)
    taken = {"manifest.json", "manifest.txt", *(path.casefold() for path in kept.values())}
    numbered = "{n}" in delivery.naming_pattern
    if numbered:
        # A changed file never gets a name the client already has.
        taken |= {old.path.casefold() for version in versions for old, _ in version}
    before = {old.id: old for version in versions for old, _ in version}
    return [
        kept.get(item.id)
        or naming.unique_path(
            delivery.folder_pattern,
            delivery.naming_pattern,
            {
                "client": client,
                "project": names.get(item.project_id, ""),
                "name": item.name,
                "width": str(item.width or ""),
                "height": str(item.height or ""),
                "format": item.format,
            },
            item.format,
            taken,
            start=_version(item, before) if numbered else 1,
        )
        for item, _ in rows
    ]


def _version(item: DeliveryItem, before: dict[uuid.UUID, DeliveryItem]) -> int:
    """1 for a new file, and one more for each time its bytes changed."""
    number = 1
    while item.renews_id is not None and (old := before.get(item.renews_id)) is not None:
        number += old.blob_id != item.blob_id
        item = old
    return number


async def _kept_paths(
    session: AsyncSession, delivery: Delivery, rows: list[tuple[DeliveryItem, Any]]
) -> dict[uuid.UUID, str]:
    """The names of files that go out again unchanged: they stay as the client has them."""
    if delivery.replaces_id is None:
        return {}
    last = await repo.get_in_org(session, Delivery, delivery.org_id, delivery.replaces_id)
    patterns = (delivery.naming_pattern, delivery.folder_pattern)
    if last is None or (last.naming_pattern, last.folder_pattern) != patterns:
        return {}
    left = {old.id: old for old, _ in await delivery_repo.items(session, last.id)}
    out: dict[uuid.UUID, str] = {}
    # Files that say what they take the place of choose first.
    for item, _ in sorted(rows, key=lambda row: row[0].renews_id is None):
        if item.renews_id is not None:
            old = left.get(item.renews_id)
        else:
            alike = (o for o in left.values() if (o.blob_id, o.name) == (item.blob_id, item.name))
            old = next(alike, None)
        if old is not None and old.blob_id == item.blob_id and old.path:
            out[item.id] = left.pop(old.id).path
    return out


async def _earlier(session: AsyncSession, delivery: Delivery) -> list[Delivery]:
    """The sent versions this one takes the place of, the latest first."""
    out: list[Delivery] = []
    seen, current = {delivery.id}, delivery
    while current.replaces_id is not None and current.replaces_id not in seen:
        found = await repo.get_in_org(session, Delivery, delivery.org_id, current.replaces_id)
        if found is None:
            break
        seen.add(found.id)
        out.append(found)
        current = found
    return out


async def renewed_at(
    session: AsyncSession, delivery: Delivery, rows: list[tuple[DeliveryItem, Any]]
) -> dict[uuid.UUID, datetime]:
    """When each file last changed, for those that took the place of an earlier one."""
    out: dict[uuid.UUID, datetime] = {}
    # Item of the version looked at -> (the file of this delivery it became, its bytes).
    follow = {item.id: (item.id, item.blob_id) for item, _ in rows}
    newer = delivery
    for version in await _earlier(session, delivery):
        before = {}
        for old, _ in await delivery_repo.items(session, version.id):
            if old.replaced_by not in follow:
                continue
            item_id, blob_id = follow[old.replaced_by]
            if old.blob_id != blob_id:
                out[item_id] = newer.sent_at
            else:
                before[old.id] = (item_id, blob_id)
        follow, newer = before, version
    return out


async def _item_views(
    session: AsyncSession, delivery: Delivery, rows: list[tuple[DeliveryItem, Any]]
) -> list[dict[str, Any]]:
    standing = await states(session, delivery, rows)
    licences = await delivery_licences.of_items(session, [i for i, _ in rows])
    out = []
    for item, blob in rows:
        row = {c.name: getattr(item, c.name) for c in DeliveryItem.__table__.columns}
        row["bytes"], row["sha256"] = blob.bytes, blob.sha256
        if delivery.status != "sent":
            row["approval_status"] = await _approval(session, item)
        row["state"], row["changes"] = standing.get(item.id, (None, []))
        row["intended"] = item.intended_at is not None
        row["has_preview"] = item.preview_blob_id is not None
        row["licences"] = licences[item.id]
        row["remakable"] = delivery.status == "sent" and export_of(item) is not None
        out.append(row)
    return out


async def states(
    session: AsyncSession, delivery: Delivery, rows: list[tuple[DeliveryItem, Any]]
) -> dict[uuid.UUID, tuple[str, list[dict[str, Any]]]]:
    """How each sent file stands against the design as it is now. Worked out when asked."""
    if delivery.status != "sent":
        return {}
    out: dict[uuid.UUID, tuple[str, list[dict[str, Any]]]] = {}
    replaced = await newest_version(session, delivery) is not None
    stored = await delivery_repo.contents(session, [i.id for i, _ in rows])
    documents: dict[uuid.UUID, dict[str, Any] | None] = {}
    now: dict[tuple[uuid.UUID, Scope], list[dict[str, Any]]] = {}
    for item, _ in rows:
        if replaced or item.replaced_by:
            out[item.id] = ("replaced", [])
            continue
        if item.project_id is None or item.snapshot_id is None:
            continue  # an uploaded file of its own: nothing to compare with
        if item.project_id not in documents:
            project = await repo.get_in_org(session, Project, item.org_id, item.project_id)
            gone = project is None or project.deleted_at is not None
            documents[item.project_id] = None if gone else project.document
        document = documents[item.project_id]
        if document is None:
            continue
        key = (item.project_id, Scope.of(item.recipe))
        if key not in now:
            now[key] = [] if key[1].gone(document) else contents_of(document, key[1])
        different = changes(stored.get(item.id, []), now[key])
        out[item.id] = ("changed" if different else "current", different[:50])
    return out


async def newest_version(
    session: AsyncSession, delivery: Delivery, *, for_links: bool = False
) -> tuple[Delivery, Any] | None:
    """(the latest sent version, when this one was first replaced), or None if it is the latest.

    `for_links` stops before a version that was kept from the links of the one before it."""
    current, replaced_at, seen = delivery, None, {delivery.id}
    while (
        later := await delivery_repo.successor(session, current, for_links)
    ) and later.id not in seen:
        replaced_at = replaced_at or later.sent_at
        current = later
        seen.add(later.id)
    return None if current is delivery else (current, replaced_at)


async def set_intended(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
    intended: bool,
) -> None:
    """The record of what was sent never changes; this only quiets the notice about one file."""
    ctx = await context(session, user_id, org_id)
    delivery = await delivery_for(session, ctx, delivery_id, "edit")
    item = await repo.get_in_org(session, DeliveryItem, org_id, item_id)
    if item is None or item.delivery_id != delivery.id or delivery.status != "sent":
        raise access.not_found("Item not found")
    item.intended_at = datetime.now(UTC) if intended else None
    await _log(session, delivery, user_id, "delivery.updated")


async def _mark_replaced(
    session: AsyncSession,
    delivery: Delivery,
    rows: list[tuple[DeliveryItem, Any]],
    actor: uuid.UUID,
) -> None:
    """Files of the earlier version that have a newer counterpart point to it."""
    old = await repo.get_in_org(session, Delivery, delivery.org_id, delivery.replaces_id)
    if old is None:
        return

    def same(item: DeliveryItem) -> tuple[Any, ...]:
        return (item.project_id, item.format, item.width, item.height, item.name)

    newer = {same(item): item.id for item, _ in rows}
    named = {item.renews_id: item.id for item, _ in rows if item.renews_id}
    for item, _ in await delivery_repo.items(session, old.id):
        item.replaced_by = named.get(item.id) or newer.get(same(item), item.replaced_by)
    await _log(session, old, actor, "delivery.replaced")


async def detail(session: AsyncSession, delivery: Delivery) -> dict[str, Any]:
    rows = await delivery_repo.items(session, delivery.id)
    fields = {c.name: getattr(delivery, c.name) for c in Delivery.__table__.columns}
    newest = await newest_version(session, delivery)
    return {
        **fields,
        "replaced_by": None
        if newest is None
        else {"id": newest[0].id, "title": newest[0].title, "sent_at": newest[0].sent_at},
        "items": await _item_views(session, delivery, rows),
        "events": await delivery_repo.events(session, delivery.id),
        "archive_ready": delivery.archive_blob_id is not None,
        "missing": [
            {"item_id": i.id, "name": i.name, "path": i.path}
            for i in await _missing(session, delivery, rows)
        ],
    }


async def _missing(
    session: AsyncSession, delivery: Delivery, rows: list[tuple[DeliveryItem, Any]]
) -> list[DeliveryItem]:
    """Files that were to be made again and are not there yet."""
    left = set(delivery.renewing) - {i.renews_id for i, _ in rows}
    if not left or delivery.replaces_id is None:
        return []
    return [i for i, _ in await delivery_repo.items(session, delivery.replaces_id) if i.id in left]


async def get_delivery(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, delivery_id: uuid.UUID
) -> dict[str, Any]:
    ctx = await context(session, user_id, org_id)
    return await detail(session, await delivery_for(session, ctx, delivery_id))


async def list_deliveries(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    status: str | None,
    limit: int,
    cursor: str | None,
) -> tuple[list[Delivery], str | None]:
    after = decode_cursor(cursor)
    ctx = await context(session, user_id, org_id)
    ids = list(await access.workspace_levels(session, ctx))
    rows = await delivery_repo.list_deliveries(session, org_id, ids, status, limit + 1, after)
    return page(rows, limit)


async def mark_ready(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, delivery_id: uuid.UUID
) -> dict[str, Any]:
    ctx = await context(session, user_id, org_id)
    delivery = await editable(session, ctx, delivery_id)
    await make_ready(session, delivery)
    return await detail(session, delivery)


async def make_ready(session: AsyncSession, delivery: Delivery) -> None:
    rows = await delivery_repo.items(session, delivery.id)
    if missing := await _missing(session, delivery, rows):
        raise AppError(
            409,
            "renewals_missing",
            "Some files have not been made again yet",
            {"items": [{"id": str(i.id), "path": i.path} for i in missing]},
        )
    if not rows:
        raise AppError(422, "empty_delivery", "Add at least one file first")
    for (item, _), path in zip(rows, await _paths(session, delivery, rows), strict=True):
        item.path = path
    delivery.status = "ready"
    await session.flush()


async def unapproved(session: AsyncSession, delivery: Delivery) -> list[DeliveryItem]:
    """Freezes what is approved now, and returns what is not."""
    rows = await delivery_repo.items(session, delivery.id)
    for item, _ in rows:
        item.approval_status = await _approval(session, item)
    return [i for i, _ in rows if i.approval_status != APPROVED]


def needs_reason(items: list[DeliveryItem]) -> AppError:
    return AppError(
        409,
        "unapproved_items",
        "Some files are not approved; give an override reason to send them anyway",
        {
            "items": [
                {"id": str(i.id), "path": i.path, "delivery_id": str(i.delivery_id)} for i in items
            ]
        },
    )


async def send(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    recipients: list[dict[str, str]],
    override_reason: str,
    expires_in_days: int,
    old_links: bool = True,
) -> tuple[Delivery, list[dict[str, Any]]]:
    ctx = await context(session, user_id, org_id)
    delivery = await editable(session, ctx, delivery_id)
    if delivery.status != "ready":
        raise AppError(409, "not_ready", "Mark the delivery ready first")
    open_ones = await unapproved(session, delivery)
    rows = await delivery_repo.items(session, delivery.id)
    licences = await delivery_licences.stopping(session, [i for i, _ in rows])
    reason = override_reason.strip()
    if not reason and open_ones:
        raise needs_reason(open_ones)
    if not reason and licences:
        raise delivery_licences.needs_reason(licences)
    if open_ones or licences:
        delivery.override_reason = reason
    if licences:
        session.add(
            DeliveryEvent(org_id=org_id, delivery_id=delivery.id, kind="licences", user_id=user_id)
        )
    await delivery_licences.remember(session, [i for i, _ in rows])
    if open_ones:
        access.require_role(ctx, "manager")
        session.add(
            DeliveryEvent(org_id=org_id, delivery_id=delivery.id, kind="override", user_id=user_id)
        )
    now = datetime.now(UTC)
    delivery.manifest = await _manifest(session, ctx, delivery, rows, now)
    delivery.status, delivery.sent_at, delivery.sent_by = "sent", now, user_id
    delivery.old_links = old_links
    session.add(DeliveryEvent(org_id=org_id, delivery_id=delivery.id, kind="sent", user_id=user_id))
    await session.flush()
    if delivery.replaces_id is not None:
        await _mark_replaced(session, delivery, rows, user_id)
    await queue.enqueue(session, BUILD_ARCHIVE, {"delivery_id": str(delivery.id)})
    links = []
    for person in recipients:
        link, token, queued = await link_service.issue(
            session,
            settings,
            ctx,
            delivery,
            permissions=["view", "download"],
            expires_in_days=expires_in_days,
            recipient_name=person["name"],
            recipient_email=person["email"],
        )
        links.append(
            {
                "link_id": link.id,
                "recipient_email": link.recipient_email,
                "token": token,
                "email_queued": queued,
            }
        )
    await job_service.apply_event(session, org_id, delivery.job_id, "delivery_sent", user_id)
    await _notify_team(session, delivery, user_id)
    await _log(session, delivery, user_id, "delivery.sent")
    return delivery, links


async def _notify_team(session: AsyncSession, delivery: Delivery, actor_id: uuid.UUID) -> None:
    if delivery.job_id is None:
        return
    people = await production_repo.people(session, delivery.org_id, [delivery.job_id])
    await notify(
        session,
        user_ids={p.user_id for p in people} - {actor_id},
        org_id=delivery.org_id,
        kind="delivery.sent",
        title=f"Delivery sent: {delivery.title}",
        object_type="delivery",
        object_id=delivery.id,
    )


async def _manifest(
    session: AsyncSession,
    ctx: OrgContext,
    delivery: Delivery,
    rows: list[tuple[DeliveryItem, Any]],
    now: datetime,
) -> dict[str, Any]:
    names = await delivery_repo.project_names(
        session, ctx.org_id, [i.project_id for i, _ in rows if i.project_id]
    )
    rounds = {}
    for item, _ in rows:
        if item.approval_status == APPROVED:
            rounds[item.id] = (await session.get(Review, item.review_id)).round
    return {
        "title": delivery.title,
        "from": ctx.org.name,
        "client": await delivery_repo.client_name(session, delivery.workspace_id),
        "delivered_at": now.isoformat(timespec="seconds"),
        "files": [
            {
                "path": item.path,
                "format": item.format,
                "width": item.width,
                "height": item.height,
                "bytes": blob.bytes,
                "sha256": blob.sha256,
                "project": names.get(item.project_id),
                "approval_status": item.approval_status,
                "approved_round": rounds.get(item.id),
                # None: nothing was recorded. An empty list: the design uses none.
                "materials": item.materials,
            }
            for item, blob in rows
        ],
    }


def manifest_text(manifest: dict[str, Any]) -> str:
    lines = [
        manifest["title"],
        f"From: {manifest['from']}",
        f"For: {manifest['client']}",
        f"Delivered: {manifest['delivered_at']}",
        "",
    ]
    for entry in manifest["files"]:
        size = f"{entry['width']}x{entry['height']}" if entry["width"] else "-"
        round_ = f" (review round {entry['approved_round']})" if entry["approved_round"] else ""
        lines += [
            entry["path"],
            f"  format: {entry['format']}   dimensions: {size}   bytes: {entry['bytes']}",
            f"  project: {entry['project'] or '-'}",
            f"  approval: {entry['approval_status'].upper()}{round_}",
            f"  sha256: {entry['sha256']}",
        ]
        recorded = entry.get("materials")
        if recorded is None:
            lines.append("  made of: not recorded")
        else:
            lines.append("  made of:" if recorded else "  made of: no pictures, fonts or sounds")
            lines += [f"    {material_line(m)}" for m in recorded]
        lines.append("")
    return "\n".join(lines)


async def download_item(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
) -> tuple[Any, str]:
    ctx = await context(session, user_id, org_id)
    delivery = await delivery_for(session, ctx, delivery_id)
    return await item_file(session, delivery, item_id)


async def item_file(
    session: AsyncSession, delivery: Delivery, item_id: uuid.UUID
) -> tuple[Any, str]:
    """(its blob, the name it is saved under)"""
    for item, blob in await delivery_repo.items(session, delivery.id):
        if item.id == item_id:
            return blob, item.path.rsplit("/", 1)[-1] or item.original_name
    raise access.not_found("Item not found")


async def archive_of(session: AsyncSession, delivery: Delivery) -> tuple[str, str]:
    """(storage key, file name) of the built archive."""
    blob = await review_repo.blob_by_id(session, delivery.org_id, delivery.archive_blob_id)
    if blob is None:
        raise AppError(409, "archive_not_ready", "The archive is still being prepared")
    return blob.storage_key, f"{naming.safe_component(delivery.title, 'delivery')}.zip"


async def staff_archive(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, delivery_id: uuid.UUID
) -> tuple[str, str]:
    ctx = await context(session, user_id, org_id)
    return await archive_of(session, await delivery_for(session, ctx, delivery_id))


# Export presets and naming conventions


async def _preset(session: AsyncSession, org_id: uuid.UUID, preset_id: uuid.UUID) -> Preset:
    preset = await repo.get_in_org(session, Preset, org_id, preset_id)
    if preset is None:
        raise access.not_found("Preset not found")
    return preset


def _check_preset(data: dict[str, Any]) -> None:
    if data["kind"] != "naming":
        return
    config = data["config"]
    try:
        for key in ("naming_pattern", "folder_pattern"):
            if key in config:
                if not isinstance(config[key], str) or len(config[key]) > 200:
                    raise ValueError("patterns are short strings")
                naming.check_pattern(config[key])
    except ValueError as exc:
        raise AppError(422, "bad_pattern", str(exc)) from exc


async def list_presets(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[Preset]:
    await context(session, user_id, org_id)
    return await repo.list_in_org(session, Preset, org_id, order_by=Preset.name)


async def save_preset(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    data: dict[str, Any],
    preset_id: uuid.UUID | None = None,
) -> Preset:
    ctx = await context(session, user_id, org_id)
    access.require_role(ctx, "creator")
    _check_preset(data)
    existing = await _preset(session, org_id, preset_id) if preset_id else None
    twins = await repo.list_in_org(
        session, Preset, org_id, Preset.kind == data["kind"], Preset.name == data["name"]
    )
    if any(t.id != preset_id for t in twins):
        raise AppError(409, "name_taken", "A preset with this name already exists")
    if existing is None:
        return await repo.add(session, Preset(org_id=org_id, **data))
    return await repo.update(session, existing, data)


async def delete_preset(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, preset_id: uuid.UUID
) -> None:
    ctx = await context(session, user_id, org_id)
    access.require_role(ctx, "creator")
    await repo.delete(session, await _preset(session, org_id, preset_id))

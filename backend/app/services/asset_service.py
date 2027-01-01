"""Stored files: blobs per tenant, project assets, and the link between documents and bytes."""

import asyncio
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Blob, Project
from app.repositories import assets as asset_repo
from app.repositories import base as repo
from app.repositories import resources as resource_repo
from app.services import access, entitlements, media
from app.storage import Storage, blob_key


async def process_upload(
    data: bytes,
    *,
    filename: str = "",
    deliverable: bool = False,
    playable: bool = False,
    library: bool = False,
) -> media.ProcessedFile:
    return await asyncio.to_thread(
        media.process,
        data,
        filename=filename,
        deliverable=deliverable,
        playable=playable,
        library=library,
    )


async def store_blob(
    session: AsyncSession,
    storage: Storage,
    file: media.ProcessedFile,
    *,
    org_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
) -> Blob:
    """Exactly one of org_id / user_id names the tenant."""
    tenant_user = None if org_id else user_id
    existing = await asset_repo.touch(session, org_id, tenant_user, file.sha256)
    if existing is None and org_id is not None:
        await entitlements.require_room(session, org_id, "storage_bytes", file.bytes)
    elif existing is None and user_id is not None:
        await entitlements.require_personal_room(session, user_id, file.bytes)
    key = blob_key(org_id=org_id, user_id=tenant_user, sha256=file.sha256)
    thumb_key = f"{key}.thumb.webp" if file.thumbnail else None
    # Written even when the row exists (a no-op if the object is there): restores a lost object.
    if file.path is not None:
        await storage.put_file(key, file.path, file.mime)
    else:
        await storage.put(key, file.data, file.mime)
    if thumb_key and file.thumbnail:
        await storage.put(thumb_key, file.thumbnail, "image/webp")
    if existing is not None:
        return existing
    await asset_repo.insert_blob(
        session,
        org_id=org_id,
        user_id=tenant_user,
        sha256=file.sha256,
        mime=file.mime,
        bytes=file.bytes,
        width=file.width,
        height=file.height,
        storage_key=key,
        thumb_key=thumb_key,
    )
    blob = await asset_repo.get_blob(session, org_id, tenant_user, file.sha256)
    assert blob is not None  # noqa: S101
    return blob


async def upload_project_asset(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    data: bytes,
) -> Blob:
    project, _ = await access.authorize_project(session, user_id, project_id, "edit")
    # A project's compositions use footage and sound; nothing else accepts them.
    file = await process_upload(data, playable=True)
    blob = await store_blob(session, storage, file, org_id=project.org_id, user_id=project.owner_id)
    await asset_repo.link(session, project.org_id, project.id, blob.id)
    return blob


async def get_project_asset(
    session: AsyncSession,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    sha256: str,
) -> Blob:
    await access.authorize_project(session, user_id, project_id)
    blob = await asset_repo.project_blob(session, project_id, sha256)
    if blob is None:
        raise access.not_found("Asset not found")
    return blob


def document_shas(document: dict[str, Any], *, sources: bool = False) -> set[str]:
    """Files a document shows. `sources` adds what edited pictures were made from, which a share
    link must never hand out."""
    shas = set()
    for asset in (document.get("assets") or {}).values():
        if not isinstance(asset, dict):
            continue
        files = [asset.get("storage")]
        layers = asset.get("layers")
        if sources and isinstance(layers, dict):
            files += [layers, layers.get("original")]
        if sources:
            files.append(asset.get("raw"))
        for file in files:
            if isinstance(file, dict) and isinstance(file.get("sha256"), str):
                shas.add(file["sha256"])
    return shas


async def sync_document(
    session: AsyncSession, user_id: uuid.UUID, project: Project, document: dict[str, Any]
) -> None:
    """After a save: attach referenced blobs the saver may already see, and track library use.

    A document is client input. Naming a hash never grants access to it: a blob is linked only
    if it is the saver's own (personal) or reachable through a resource or project they can see.
    """
    shas = document_shas(document, sources=True)
    linked = await asset_repo.linked_shas(session, project.id)
    if project.org_id is None:
        if missing := shas - linked:
            for blob in await asset_repo.blobs_by_sha(session, None, project.owner_id, missing):
                await asset_repo.link(session, None, project.id, blob.id)
        return

    org_id = project.org_id
    await asset_repo.drop_stale_usages(session, org_id, project.id, shas)
    if not shas:
        return
    ctx = await access.authorize_org(session, user_id, org_id, tenant=False)
    levels = await access.workspace_levels(session, ctx)
    scope = resource_repo.Scope(org_id, list(levels), ctx.sees_org_wide)
    blobs = await asset_repo.blobs_by_sha(session, org_id, None, shas)
    visible = await resource_repo.search(
        session, scope, resource_repo.Filters(blob_ids=tuple(b.id for b in blobs)), None
    )
    reachable = {blob.id for _, blob in visible}
    for blob in blobs:
        if blob.sha256 in linked:
            continue
        if blob.id in reachable or await asset_repo.blob_used_in_workspaces(
            session, blob.id, list(levels)
        ):
            await asset_repo.link(session, org_id, project.id, blob.id)
    for resource, _ in visible:
        await asset_repo.add_usage(session, org_id, resource.id, project.id)


async def find_workspace_org(session: AsyncSession, workspace_id: uuid.UUID) -> uuid.UUID:
    """Only to learn which organisation to authorise against; grants nothing."""
    org_id = await asset_repo.workspace_org(session, workspace_id)
    if org_id is None:
        raise access.not_found("Workspace not found")
    return org_id


async def rehome_assets(
    session: AsyncSession, storage: Storage, project: Project, org_id: uuid.UUID
) -> None:
    """Moving a personal project: its files are copied into the organisation's namespace."""
    for link, blob in await asset_repo.project_links(session, project.id):
        data = await storage.get(blob.storage_key)
        thumb = await storage.get(blob.thumb_key) if blob.thumb_key else None
        file = media.ProcessedFile(data, blob.mime, blob.sha256, blob.width, blob.height, thumb)
        copy = await store_blob(session, storage, file, org_id=org_id, user_id=None)
        await repo.update(session, link, {"org_id": org_id, "blob_id": copy.id})

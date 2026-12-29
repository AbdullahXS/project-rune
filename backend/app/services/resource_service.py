"""Organisation resource library: folders, resources, collections."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Blob, Collection, CollectionItem, Resource, ResourceFolder
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import resources as resource_repo
from app.repositories.resources import Filters, Scope
from app.services import access, asset_service, keeping, media
from app.services.access import OrgContext
from app.services.activity_service import record_activity
from app.services.pagination import decode_cursor, page
from app.storage import Storage

MAX_FOLDER_DEPTH = 10
# A `.rune` file is one of these; which one, only the person who shares it can say.
RUNE_KINDS = ("template", "part", "kit")


async def _scope(session: AsyncSession, ctx: OrgContext) -> Scope:
    levels = await access.workspace_levels(session, ctx)
    return Scope(ctx.org_id, list(levels), ctx.sees_org_wide)


async def resource_for(
    session: AsyncSession, ctx: OrgContext, resource_id: uuid.UUID, level: str = "view"
) -> tuple[Resource, Blob]:
    found = await resource_repo.get(session, ctx.org_id, resource_id)
    if found is None:
        raise access.not_found("Resource not found")
    await access.authorize_library(session, ctx, found[0].workspace_id, level)
    return found


async def _folder(
    session: AsyncSession, ctx: OrgContext, folder_id: uuid.UUID, level: str = "view"
) -> ResourceFolder:
    folder = await repo.get_in_org(session, ResourceFolder, ctx.org_id, folder_id)
    if folder is None:
        raise access.not_found("Folder not found")
    await access.authorize_library(session, ctx, folder.workspace_id, level)
    return folder


def _folder_must_match(folder: ResourceFolder, workspace_id: uuid.UUID | None) -> None:
    if folder.workspace_id != workspace_id:
        raise AppError(422, "workspace_mismatch", "Folder belongs to a different workspace")


async def _log(session: AsyncSession, ctx: OrgContext, resource: Resource, verb: str) -> None:
    await record_activity(
        session,
        org_id=ctx.org_id,
        actor_id=ctx.user_id,
        verb=verb,
        object_type="resource",
        object_id=resource.id,
        workspace_id=resource.workspace_id,
        meta={"name": resource.name},
    )


async def create_resource(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    data: bytes | media.ProcessedFile,
    *,
    name: str,
    workspace_id: uuid.UUID | None,
    folder_id: uuid.UUID | None,
    tags: list[str],
    description: str,
    license: str,
    source_url: str,
    kind: str | None = None,
    seconds: float | None = None,
    filename: str = "",
) -> tuple[Resource, Blob, list[uuid.UUID]]:
    """Returns the resource, its blob and the visible resources with identical bytes."""
    ctx = await access.authorize_org(session, user_id, org_id)
    if folder_id is not None:
        folder = await _folder(session, ctx, folder_id)
        workspace_id = workspace_id or folder.workspace_id
        _folder_must_match(folder, workspace_id)
    await access.authorize_library(session, ctx, workspace_id, "edit")
    file = (
        data
        if isinstance(data, media.ProcessedFile)
        else await asset_service.process_upload(data, filename=filename, library=True)
    )
    if kind is not None and file.kind not in RUNE_KINDS:
        raise AppError(422, "wrong_kind", "Only a .rune file can be a template, part or kit")
    blob = await asset_service.store_blob(session, storage, file, org_id=org_id, user_id=None)
    scope = await _scope(session, ctx)
    twins = await resource_repo.search(session, scope, Filters(blob_ids=(blob.id,)), 50)
    resource = await repo.add(
        session,
        Resource(
            org_id=org_id,
            workspace_id=workspace_id,
            folder_id=folder_id,
            blob_id=blob.id,
            name=name,
            kind=kind or file.kind,
            seconds=seconds if file.kind in ("video", "audio") else None,
            tags=tags,
            description=description,
            license=license,
            source_url=source_url,
            owner_id=user_id,
        ),
    )
    await _log(session, ctx, resource, "resource.created")
    return resource, blob, [r.id for r, _ in twins]


async def search_resources(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    filters: Filters,
    limit: int,
    cursor: str | None,
) -> tuple[list[tuple[Resource, Blob]], str | None]:
    after = decode_cursor(cursor)
    ctx = await access.authorize_org(session, user_id, org_id)
    scope = await _scope(session, ctx)
    rows = await resource_repo.search(session, scope, filters, limit + 1, after)
    resources, next_cursor = page([r for r, _ in rows], limit)
    return rows[: len(resources)], next_cursor


async def duplicates(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[tuple[str, list[tuple[Resource, Blob]]]]:
    ctx = await access.authorize_org(session, user_id, org_id)
    scope = await _scope(session, ctx)
    blob_ids = await resource_repo.duplicated_blob_ids(session, scope)
    rows = await resource_repo.search(session, scope, Filters(blob_ids=tuple(blob_ids)), None)
    groups: dict[str, list[tuple[Resource, Blob]]] = {}
    for resource, blob in rows:
        groups.setdefault(blob.sha256, []).append((resource, blob))
    return list(groups.items())


async def get_resource(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, resource_id: uuid.UUID
) -> tuple[Resource, Blob]:
    ctx = await access.authorize_org(session, user_id, org_id)
    return await resource_for(session, ctx, resource_id)


async def update_resource(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    resource_id: uuid.UUID,
    values: dict[str, Any],
) -> tuple[Resource, Blob]:
    ctx = await access.authorize_org(session, user_id, org_id)
    resource, blob = await resource_for(session, ctx, resource_id, "edit")
    workspace_id = values.get("workspace_id", resource.workspace_id)
    if workspace_id != resource.workspace_id:
        await access.authorize_library(session, ctx, workspace_id, "edit")
        values.setdefault("folder_id", None)
    if values.get("folder_id") is not None:
        _folder_must_match(await _folder(session, ctx, values["folder_id"]), workspace_id)
    if values:
        await repo.update(session, resource, values)
        await _log(session, ctx, resource, "resource.updated")
    return resource, blob


async def set_preview(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    resource_id: uuid.UUID,
    data: bytes,
) -> tuple[Resource, Blob]:
    """A still of a film, the wave of a sound, a view of a model: the Studio draws it."""
    ctx = await access.authorize_org(session, user_id, org_id)
    resource, blob = await resource_for(session, ctx, resource_id, "edit")
    picture = await asset_service.process_upload(data)
    if picture.kind != "image":
        raise AppError(422, "invalid_image", "A preview has to be a picture")
    stored = await asset_service.store_blob(session, storage, picture, org_id=org_id, user_id=None)
    await repo.update(session, resource, {"preview_blob_id": stored.id})
    return resource, blob


async def thumbnail(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    resource_id: uuid.UUID,
) -> tuple[bytes, str]:
    ctx = await access.authorize_org(session, user_id, org_id)
    resource, blob = await resource_for(session, ctx, resource_id)
    if resource.preview_blob_id is not None:
        own = await repo.get_in_org(session, Blob, org_id, resource.preview_blob_id)
        if own is not None:
            return await storage.get(own.storage_key), own.mime
    if blob.thumb_key is None:
        raise AppError(404, "not_found", "No thumbnail for this file type")
    return await storage.get(blob.thumb_key), "image/webp"


async def delete_resource(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, resource_id: uuid.UUID
) -> None:
    """Soft delete: projects that already use the file keep working."""
    ctx = await access.authorize_org(session, user_id, org_id)
    resource, _ = await resource_for(session, ctx, resource_id, "edit")
    await repo.update(session, resource, keeping.deletion(session, datetime.now(UTC)))
    await _log(session, ctx, resource, "resource.deleted")


async def resource_usage(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, resource_id: uuid.UUID
) -> list[Any]:
    ctx = await access.authorize_org(session, user_id, org_id)
    await resource_for(session, ctx, resource_id)
    levels = await access.workspace_levels(session, ctx)
    return await resource_repo.usages(session, org_id, resource_id, list(levels))


# Folders


async def list_folders(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[ResourceFolder]:
    ctx = await access.authorize_org(session, user_id, org_id)
    scope = await _scope(session, ctx)
    return await repo.list_in_org(
        session,
        ResourceFolder,
        org_id,
        scope.clause(ResourceFolder.workspace_id),
        order_by=ResourceFolder.name,
    )


async def create_folder(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    name: str,
    workspace_id: uuid.UUID | None,
    parent_id: uuid.UUID | None,
) -> ResourceFolder:
    ctx = await access.authorize_org(session, user_id, org_id)
    if parent_id is not None:
        parent = await _folder(session, ctx, parent_id)
        workspace_id = workspace_id or parent.workspace_id
        _folder_must_match(parent, workspace_id)
    await access.authorize_library(session, ctx, workspace_id, "edit")
    if parent_id is not None and len(await _ancestors(session, ctx, parent_id)) >= MAX_FOLDER_DEPTH:
        raise AppError(422, "folder_too_deep", "Folders are nested too deeply")
    return await repo.add(
        session,
        ResourceFolder(org_id=org_id, workspace_id=workspace_id, parent_id=parent_id, name=name),
    )


async def _ancestors(
    session: AsyncSession, ctx: OrgContext, folder_id: uuid.UUID | None
) -> list[uuid.UUID]:
    """The folder itself and every folder above it."""
    chain: list[uuid.UUID] = []
    while folder_id is not None and folder_id not in chain:
        chain.append(folder_id)
        folder = await repo.get_in_org(session, ResourceFolder, ctx.org_id, folder_id)
        folder_id = folder.parent_id if folder else None
    return chain


async def update_folder(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    folder_id: uuid.UUID,
    values: dict[str, Any],
) -> ResourceFolder:
    ctx = await access.authorize_org(session, user_id, org_id)
    folder = await _folder(session, ctx, folder_id, "edit")
    parent_id = values.get("parent_id")
    if parent_id is not None:
        # Serialise tree moves per organisation, or two concurrent moves could form a cycle.
        await org_repo.get_org(session, org_id, for_update=True)
        _folder_must_match(await _folder(session, ctx, parent_id), folder.workspace_id)
        chain = await _ancestors(session, ctx, parent_id)
        if folder.id in chain:
            raise AppError(422, "folder_cycle", "A folder cannot be moved inside itself")
        if len(chain) >= MAX_FOLDER_DEPTH:
            raise AppError(422, "folder_too_deep", "Folders are nested too deeply")
    return await repo.update(session, folder, values)


async def delete_folder(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, folder_id: uuid.UUID
) -> None:
    ctx = await access.authorize_org(session, user_id, org_id)
    folder = await _folder(session, ctx, folder_id, "edit")
    if not await resource_repo.folder_is_empty(session, folder.id):
        raise AppError(409, "folder_not_empty", "Move or delete the folder's contents first")
    await repo.delete(session, folder)


# Collections


async def _collection(
    session: AsyncSession, ctx: OrgContext, collection_id: uuid.UUID, level: str = "view"
) -> Collection:
    row = await repo.get_in_org(session, Collection, ctx.org_id, collection_id)
    if row is None:
        raise access.not_found("Collection not found")
    await access.authorize_library(session, ctx, row.workspace_id, level)
    return row


async def list_collections(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[Collection]:
    ctx = await access.authorize_org(session, user_id, org_id)
    scope = await _scope(session, ctx)
    return await repo.list_in_org(
        session,
        Collection,
        org_id,
        scope.clause(Collection.workspace_id),
        order_by=Collection.name,
    )


async def create_collection(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    name: str,
    description: str,
    workspace_id: uuid.UUID | None,
) -> Collection:
    ctx = await access.authorize_org(session, user_id, org_id)
    await access.authorize_library(session, ctx, workspace_id, "edit")
    return await repo.add(
        session,
        Collection(org_id=org_id, name=name, description=description, workspace_id=workspace_id),
    )


async def update_collection(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    collection_id: uuid.UUID,
    values: dict[str, Any],
) -> Collection:
    ctx = await access.authorize_org(session, user_id, org_id)
    row = await _collection(session, ctx, collection_id, "edit")
    return await repo.update(session, row, values)


async def delete_collection(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, collection_id: uuid.UUID
) -> None:
    ctx = await access.authorize_org(session, user_id, org_id)
    await repo.delete(session, await _collection(session, ctx, collection_id, "edit"))


async def add_to_collection(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    collection_id: uuid.UUID,
    resource_id: uuid.UUID,
) -> None:
    ctx = await access.authorize_org(session, user_id, org_id)
    collection = await _collection(session, ctx, collection_id, "edit")
    resource, _ = await resource_for(session, ctx, resource_id)
    if collection.workspace_id and resource.workspace_id not in (None, collection.workspace_id):
        raise AppError(422, "workspace_mismatch", "Resource belongs to a different workspace")
    if await resource_repo.get_item(session, collection_id, resource_id) is None:
        await repo.add(
            session,
            CollectionItem(org_id=org_id, collection_id=collection_id, resource_id=resource_id),
        )


async def remove_from_collection(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    collection_id: uuid.UUID,
    resource_id: uuid.UUID,
) -> None:
    ctx = await access.authorize_org(session, user_id, org_id)
    await _collection(session, ctx, collection_id, "edit")
    item = await resource_repo.get_item(session, collection_id, resource_id)
    if item is not None:
        await repo.delete(session, item)


async def collections_of(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, resource_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[dict[str, Any]]]:
    ctx = await access.authorize_org(session, user_id, org_id)
    scope = await _scope(session, ctx)
    found: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for resource_id, collection_id, name in await resource_repo.collections_of(
        session, scope, resource_ids
    ):
        found.setdefault(resource_id, []).append({"id": collection_id, "name": name})
    return found

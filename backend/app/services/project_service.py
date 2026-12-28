"""Project/snapshot business logic. Every access goes through services/access.py."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Project
from app.repositories import base as repo
from app.repositories import projects as project_repo
from app.repositories import snapshots as snapshot_repo
from app.services import access, asset_service, live, publication_service
from app.services.activity_service import record_activity
from app.services.document_validation import default_document, ensure_valid_document
from app.services.pagination import decode_cursor, page
from app.storage import Storage


async def _log(session: AsyncSession, user_id: uuid.UUID, project: Project, verb: str) -> None:
    if project.org_id is not None:
        await record_activity(
            session,
            org_id=project.org_id,
            actor_id=user_id,
            verb=verb,
            object_type="project",
            object_id=project.id,
            workspace_id=project.workspace_id,
            meta={"name": project.name},
        )


async def list_projects(
    session: AsyncSession, owner_id: uuid.UUID, limit: int, cursor: str | None
) -> tuple[list[Any], str | None]:
    """Personal projects only; organisation projects are listed per organisation."""
    rows = await project_repo.list_personal(session, owner_id, limit + 1, decode_cursor(cursor))
    return page(rows, limit, "updated_at")


async def list_org_projects(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    workspace_id: uuid.UUID | None,
    limit: int,
    cursor: str | None,
) -> tuple[list[Any], str | None]:
    after = decode_cursor(cursor)
    ctx = await access.authorize_org(session, user_id, org_id)
    if workspace_id is not None:
        await access.authorize_workspace(session, ctx, workspace_id)
        ids = [workspace_id]
    else:
        ids = list(await access.workspace_levels(session, ctx))
    rows = await project_repo.list_in_workspaces(session, org_id, ids, limit + 1, after)
    return page(rows, limit, "updated_at")


async def _create(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    name: str,
    kind: str,
    folder: str | None,
    document: dict[str, Any] | None,
    max_bytes: int,
    org_id: uuid.UUID | None = None,
    workspace_id: uuid.UUID | None = None,
) -> Project:
    doc = document if document is not None else default_document(name, kind)
    schema_version = ensure_valid_document(doc, max_bytes)
    project = await project_repo.create(
        session,
        owner_id=user_id,
        name=name,
        kind=kind,
        folder=folder,
        document=doc,
        schema_version=schema_version,
        org_id=org_id,
        workspace_id=workspace_id,
    )
    await asset_service.sync_document(session, user_id, project, doc)
    return project


async def create_project(
    session: AsyncSession,
    owner_id: uuid.UUID,
    *,
    name: str,
    kind: str,
    folder: str | None,
    document: dict[str, Any] | None,
    max_bytes: int,
) -> Project:
    return await _create(
        session,
        owner_id,
        name=name,
        kind=kind,
        folder=folder,
        document=document,
        max_bytes=max_bytes,
    )


async def create_org_project(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    workspace_id: uuid.UUID,
    *,
    name: str,
    kind: str,
    folder: str | None,
    document: dict[str, Any] | None,
    max_bytes: int,
) -> Project:
    ctx = await access.authorize_org(session, user_id, org_id)
    await access.authorize_workspace(session, ctx, workspace_id, "edit")
    project = await _create(
        session,
        user_id,
        name=name,
        kind=kind,
        folder=folder,
        document=document,
        max_bytes=max_bytes,
        org_id=org_id,
        workspace_id=workspace_id,
    )
    await _log(session, user_id, project, "project.created")
    return project


async def move_to_workspace(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    workspace_id: uuid.UUID,
) -> Project:
    """A personal project becomes an organisation project. The caller must own it and be able
    to edit the target workspace. Runs as the system role because it crosses the boundary."""
    project, current = await access.authorize_project(session, user_id, project_id, "edit")
    if current is not None:
        raise AppError(409, "not_personal", "Only personal projects can be moved")
    workspace = await asset_service.find_workspace_org(session, workspace_id)
    ctx = await access.authorize_org(session, user_id, workspace, tenant=False)
    await access.authorize_workspace(session, ctx, workspace_id, "edit")
    await asset_service.rehome_assets(session, storage, project, ctx.org_id)
    await publication_service.project_moved(session, user_id, project.id, ctx.org_id)
    await repo.update(
        session,
        project,
        {"org_id": ctx.org_id, "workspace_id": workspace_id, "folder": None},
    )
    await access.set_tenant(session, ctx.org_id)
    await asset_service.sync_document(session, user_id, project, project.document)
    await _log(session, user_id, project, "project.moved_in")
    return project


async def get_project(session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID) -> Project:
    project, _ = await access.authorize_project(session, user_id, project_id)
    return project


async def update_project(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, values: dict[str, Any]
) -> Project:
    project, _ = await access.authorize_project(session, user_id, project_id, "edit")
    if not values:
        raise AppError(422, "empty_update", "Provide name and/or folder")
    return await project_repo.update_meta(session, project, values)


async def put_document(
    session: AsyncSession,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    base_revision: int,
    document: dict[str, Any],
    max_bytes: int,
) -> tuple[int, datetime]:
    project, _ = await access.authorize_project(session, user_id, project_id, "edit")
    schema_version = ensure_valid_document(document, max_bytes)
    result = await project_repo.replace_document(
        session,
        project.id,
        base_revision,
        document,
        schema_version,
        name=str(document["meta"]["name"])[:200],
        kind=str(document["meta"]["kind"]),
    )
    if result is None:
        # Re-read: the CAS lost, report the revision that won.
        await session.refresh(project)
        raise AppError(
            409,
            "revision_conflict",
            "The project has a newer revision",
            {"current_revision": project.revision, "base_revision": base_revision},
        )
    await asset_service.sync_document(session, user_id, project, document)
    await live.publish(
        session,
        "project",
        org_id=project.org_id,
        workspace_id=project.workspace_id,
        object_type="project",
        object_id=project.id,
        users=None if project.org_id else [project.owner_id],
        revision=result[0],
    )
    return result


async def delete_project(session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID) -> None:
    project, _ = await access.authorize_project(session, user_id, project_id, "edit")
    await project_repo.soft_delete(session, project, datetime.now(UTC))
    await publication_service.project_deleted(session, user_id, project_id)
    await _log(session, user_id, project, "project.deleted")


async def list_snapshots(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, limit: int
) -> list[Any]:
    await access.authorize_project(session, user_id, project_id)
    return await snapshot_repo.list_for_project(session, project_id, limit)


async def create_snapshot(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, label: str, reason: str
) -> Any:
    project, _ = await access.authorize_project(session, user_id, project_id, "edit")
    return await snapshot_repo.create(
        session,
        project_id=project.id,
        revision=project.revision,
        label=label,
        reason=reason,
        document=project.document,
        created_by=user_id,
    )


async def get_snapshot(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, snapshot_id: uuid.UUID
) -> Any:
    await access.authorize_project(session, user_id, project_id)
    snap = await snapshot_repo.get(session, project_id, snapshot_id)
    if snap is None:
        raise AppError(404, "not_found", "Snapshot not found")
    return snap

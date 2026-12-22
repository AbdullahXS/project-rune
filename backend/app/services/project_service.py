"""Project/snapshot business logic. Ownership is enforced here: foreign ids look like 404."""

import base64
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Project
from app.repositories import projects as project_repo
from app.repositories import snapshots as snapshot_repo
from app.services.document_validation import default_document, ensure_valid_document


def _not_found() -> AppError:
    return AppError(404, "not_found", "Project not found")


async def _owned(session: AsyncSession, project_id: uuid.UUID, owner_id: uuid.UUID) -> Project:
    project = await project_repo.get_owned(session, project_id, owner_id)
    if project is None:
        raise _not_found()
    return project


def encode_cursor(updated_at: datetime, project_id: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(f"{updated_at.isoformat()}|{project_id}".encode()).decode()


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        ts, pid = base64.urlsafe_b64decode(cursor.encode()).decode().split("|")
        return datetime.fromisoformat(ts), uuid.UUID(pid)
    except (ValueError, UnicodeDecodeError) as exc:
        raise AppError(400, "bad_cursor", "Invalid pagination cursor") from exc


async def list_projects(
    session: AsyncSession, owner_id: uuid.UUID, limit: int, cursor: str | None
) -> tuple[list[Any], str | None]:
    after = decode_cursor(cursor) if cursor else None
    rows = await project_repo.list_owned(session, owner_id, limit + 1, after)
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        next_cursor = encode_cursor(rows[-1].updated_at, rows[-1].id)
    return rows, next_cursor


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
    doc = document if document is not None else default_document(name, kind)
    schema_version = ensure_valid_document(doc, max_bytes)
    return await project_repo.create(
        session,
        owner_id=owner_id,
        name=name,
        kind=kind,
        folder=folder,
        document=doc,
        schema_version=schema_version,
    )


async def get_project(session: AsyncSession, owner_id: uuid.UUID, project_id: uuid.UUID) -> Project:
    return await _owned(session, project_id, owner_id)


async def update_project(
    session: AsyncSession, owner_id: uuid.UUID, project_id: uuid.UUID, values: dict[str, Any]
) -> Project:
    project = await _owned(session, project_id, owner_id)
    if not values:
        raise AppError(422, "empty_update", "Provide name and/or folder")
    return await project_repo.update_meta(session, project, values)


async def put_document(
    session: AsyncSession,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    base_revision: int,
    document: dict[str, Any],
    max_bytes: int,
) -> tuple[int, datetime]:
    project = await _owned(session, project_id, owner_id)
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
    return result


async def delete_project(session: AsyncSession, owner_id: uuid.UUID, project_id: uuid.UUID) -> None:
    project = await _owned(session, project_id, owner_id)
    await project_repo.soft_delete(session, project, datetime.now(UTC))


async def list_snapshots(
    session: AsyncSession, owner_id: uuid.UUID, project_id: uuid.UUID, limit: int
) -> list[Any]:
    await _owned(session, project_id, owner_id)
    return await snapshot_repo.list_for_project(session, project_id, limit)


async def create_snapshot(
    session: AsyncSession, owner_id: uuid.UUID, project_id: uuid.UUID, label: str, reason: str
) -> Any:
    project = await _owned(session, project_id, owner_id)
    return await snapshot_repo.create(
        session,
        project_id=project.id,
        revision=project.revision,
        label=label,
        reason=reason,
        document=project.document,
        created_by=owner_id,
    )


async def get_snapshot(
    session: AsyncSession, owner_id: uuid.UUID, project_id: uuid.UUID, snapshot_id: uuid.UUID
) -> Any:
    await _owned(session, project_id, owner_id)
    snap = await snapshot_repo.get(session, project_id, snapshot_id)
    if snap is None:
        raise AppError(404, "not_found", "Snapshot not found")
    return snap

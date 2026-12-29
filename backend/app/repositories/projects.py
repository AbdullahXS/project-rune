import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import and_, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, User


async def create(
    session: AsyncSession,
    *,
    owner_id: uuid.UUID,
    name: str,
    kind: str,
    folder: str | None,
    document: dict[str, Any],
    schema_version: int,
    org_id: uuid.UUID | None = None,
    workspace_id: uuid.UUID | None = None,
) -> Project:
    project = Project(
        owner_id=owner_id,
        org_id=org_id,
        workspace_id=workspace_id,
        name=name,
        kind=kind,
        folder=folder,
        document=document,
        schema_version=schema_version,
        revision=1,
        changed_by=owner_id,
    )
    session.add(project)
    await session.flush()
    await session.refresh(project)
    return project


async def get_live(session: AsyncSession, project_id: uuid.UUID) -> Project | None:
    """No authorisation here: only app.services.access may call this."""
    return await session.scalar(
        select(Project).where(Project.id == project_id, Project.deleted_at.is_(None))
    )


_SUMMARY = (
    Project.id,
    Project.owner_id,
    Project.org_id,
    Project.workspace_id,
    Project.name,
    Project.kind,
    Project.folder,
    Project.schema_version,
    Project.revision,
    Project.created_at,
    Project.updated_at,
    User.display_name.label("changed_by_name"),
)


async def _list(
    session: AsyncSession,
    where: tuple[Any, ...],
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Project]:
    """Keyset pagination on (updated_at desc, id desc). Columns are selected explicitly so the
    JSONB body is never loaded."""
    stmt = (
        select(*_SUMMARY)
        .outerjoin(User, User.id == Project.changed_by)
        .where(*where, Project.deleted_at.is_(None))
    )
    if after:
        ts, pid = after
        stmt = stmt.where(
            or_(Project.updated_at < ts, and_(Project.updated_at == ts, Project.id < pid))
        )
    stmt = stmt.order_by(Project.updated_at.desc(), Project.id.desc()).limit(limit)
    return list((await session.execute(stmt)).all())  # type: ignore[arg-type]


async def list_personal(
    session: AsyncSession,
    owner_id: uuid.UUID,
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Project]:
    return await _list(
        session, (Project.owner_id == owner_id, Project.org_id.is_(None)), limit, after
    )


async def list_in_workspaces(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: list[uuid.UUID],
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Project]:
    return await _list(
        session, (Project.org_id == org_id, Project.workspace_id.in_(workspace_ids)), limit, after
    )


async def update_meta(session: AsyncSession, project: Project, values: dict[str, Any]) -> Project:
    for key, value in values.items():
        setattr(project, key, value)
    await session.flush()
    await session.refresh(project)
    return project


async def replace_document(
    session: AsyncSession,
    project_id: uuid.UUID,
    base_revision: int,
    document: dict[str, Any],
    schema_version: int,
    *,
    name: str,
    kind: str,
    changed_by: uuid.UUID,
) -> tuple[int, datetime] | None:
    """Atomic compare-and-swap on revision. Returns (new_revision, updated_at) or None."""
    stmt = (
        update(Project)
        .where(
            Project.id == project_id,
            Project.revision == base_revision,
            Project.deleted_at.is_(None),
        )
        .values(
            document=document,
            schema_version=schema_version,
            name=name,
            kind=kind,
            changed_by=changed_by,
            revision=Project.revision + 1,
        )
        .returning(Project.revision, Project.updated_at)
    )
    row = (await session.execute(stmt)).first()
    return (row[0], row[1]) if row else None

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import and_, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project


async def create(
    session: AsyncSession,
    *,
    owner_id: uuid.UUID,
    name: str,
    kind: str,
    folder: str | None,
    document: dict[str, Any],
    schema_version: int,
) -> Project:
    project = Project(
        owner_id=owner_id,
        name=name,
        kind=kind,
        folder=folder,
        document=document,
        schema_version=schema_version,
        revision=1,
    )
    session.add(project)
    await session.flush()
    await session.refresh(project)
    return project


async def get_owned(
    session: AsyncSession, project_id: uuid.UUID, owner_id: uuid.UUID
) -> Project | None:
    return await session.scalar(
        select(Project).where(
            Project.id == project_id,
            Project.owner_id == owner_id,
            Project.deleted_at.is_(None),
        )
    )


async def list_owned(
    session: AsyncSession,
    owner_id: uuid.UUID,
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Project]:
    """Keyset pagination on (updated_at desc, id desc). Documents are deferred-free here:
    we select columns explicitly so the JSONB body is never loaded."""
    cols = [
        Project.id,
        Project.owner_id,
        Project.name,
        Project.kind,
        Project.folder,
        Project.schema_version,
        Project.revision,
        Project.created_at,
        Project.updated_at,
    ]
    stmt = select(*cols).where(Project.owner_id == owner_id, Project.deleted_at.is_(None))
    if after:
        ts, pid = after
        stmt = stmt.where(
            or_(Project.updated_at < ts, and_(Project.updated_at == ts, Project.id < pid))
        )
    stmt = stmt.order_by(Project.updated_at.desc(), Project.id.desc()).limit(limit)
    return list((await session.execute(stmt)).all())  # type: ignore[arg-type]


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
            revision=Project.revision + 1,
        )
        .returning(Project.revision, Project.updated_at)
    )
    row = (await session.execute(stmt)).first()
    return (row[0], row[1]) if row else None


async def soft_delete(session: AsyncSession, project: Project, now: datetime) -> None:
    project.deleted_at = now
    await session.flush()

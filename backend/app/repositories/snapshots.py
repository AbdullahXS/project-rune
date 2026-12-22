import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ProjectSnapshot, SnapshotReason


async def create(
    session: AsyncSession,
    *,
    project_id: uuid.UUID,
    revision: int,
    label: str,
    reason: str,
    document: dict[str, Any],
    created_by: uuid.UUID,
) -> ProjectSnapshot:
    snap = ProjectSnapshot(
        project_id=project_id,
        revision=revision,
        label=label,
        reason=SnapshotReason(reason),
        document=document,
        created_by=created_by,
    )
    session.add(snap)
    await session.flush()
    await session.refresh(snap)
    return snap


async def list_for_project(
    session: AsyncSession, project_id: uuid.UUID, limit: int
) -> list[ProjectSnapshot]:
    cols = [
        ProjectSnapshot.id,
        ProjectSnapshot.project_id,
        ProjectSnapshot.revision,
        ProjectSnapshot.label,
        ProjectSnapshot.reason,
        ProjectSnapshot.created_by,
        ProjectSnapshot.created_at,
    ]
    stmt = (
        select(*cols)
        .where(ProjectSnapshot.project_id == project_id)
        .order_by(ProjectSnapshot.created_at.desc(), ProjectSnapshot.id.desc())
        .limit(limit)
    )
    return list((await session.execute(stmt)).all())  # type: ignore[arg-type]


async def get(
    session: AsyncSession, project_id: uuid.UUID, snapshot_id: uuid.UUID
) -> ProjectSnapshot | None:
    return await session.scalar(
        select(ProjectSnapshot).where(
            ProjectSnapshot.id == snapshot_id, ProjectSnapshot.project_id == project_id
        )
    )

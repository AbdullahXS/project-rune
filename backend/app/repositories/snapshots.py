import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import case, delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import DeliveryItem, ProjectSnapshot, Review, SnapshotReason, User


async def create(
    session: AsyncSession,
    *,
    project_id: uuid.UUID,
    revision: int,
    label: str,
    reason: str,
    document: dict[str, Any],
    created_by: uuid.UUID,
    changed_by: uuid.UUID | None = None,
    created_at: datetime | None = None,
) -> ProjectSnapshot:
    snap = ProjectSnapshot(
        project_id=project_id,
        revision=revision,
        label=label,
        reason=SnapshotReason(reason),
        document=document,
        created_by=created_by,
        changed_by=changed_by,
    )
    if created_at is not None:
        snap.created_at = created_at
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
        User.display_name.label("author"),
    ]
    # Nobody asked for an automatic one: it is by whoever had worked on the design.
    author = case(
        (ProjectSnapshot.reason == SnapshotReason.auto, ProjectSnapshot.changed_by),
        else_=ProjectSnapshot.created_by,
    )
    stmt = (
        select(*cols)
        .outerjoin(User, User.id == author)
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


async def newest(session: AsyncSession, project_id: uuid.UUID) -> tuple[int, datetime] | None:
    """Revision and time of the last version, whoever asked for it."""
    row = (
        await session.execute(
            select(ProjectSnapshot.revision, ProjectSnapshot.created_at)
            .where(ProjectSnapshot.project_id == project_id)
            .order_by(ProjectSnapshot.revision.desc(), ProjectSnapshot.created_at.desc())
            .limit(1)
        )
    ).first()
    return (row[0], row[1]) if row else None


async def automatic(
    session: AsyncSession, project_id: uuid.UUID
) -> list[tuple[uuid.UUID, datetime]]:
    """Versions nobody asked for and nothing refers to, newest first."""
    stmt = (
        select(ProjectSnapshot.id, ProjectSnapshot.created_at)
        .where(
            ProjectSnapshot.project_id == project_id,
            ProjectSnapshot.reason == SnapshotReason.auto,
            ProjectSnapshot.label == "",
            ~select(Review.id).where(Review.snapshot_id == ProjectSnapshot.id).exists(),
            ~select(DeliveryItem.id).where(DeliveryItem.snapshot_id == ProjectSnapshot.id).exists(),
        )
        .order_by(ProjectSnapshot.created_at.desc(), ProjectSnapshot.id.desc())
    )
    return [(row[0], row[1]) for row in (await session.execute(stmt)).all()]


async def drop(session: AsyncSession, ids: Sequence[uuid.UUID]) -> None:
    if ids:
        await session.execute(delete(ProjectSnapshot).where(ProjectSnapshot.id.in_(ids)))

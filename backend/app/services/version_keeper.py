"""When the server keeps a version without being asked, and which of them stay. The same idea as
`keeper.ts` in the Studio, for everybody who works on the project."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project
from app.repositories import snapshots as snapshot_repo

EVERY = timedelta(minutes=10)
MOST = 50


def due(
    *,
    revision: int,
    created: datetime,
    updated: datetime,
    newest: tuple[int, datetime] | None,
    now: datetime,
) -> bool:
    """Whether the stored design is kept before the next one takes its place: ten minutes of work
    after the last version, and how it was left before a pause."""
    if newest and newest[0] == revision:
        return False
    return updated - (newest[1] if newest else created) >= EVERY or now - updated >= EVERY


def outgrown(versions: Sequence[tuple[uuid.UUID, datetime]], now: datetime) -> list[uuid.UUID]:
    """Newest first: all of the last day stay, then the last of each day for a month, then the last
    of each week."""
    seen: set[tuple[int, int]] = set()
    drop: list[uuid.UUID] = []
    kept = 0
    for version_id, at in versions:
        age = now - at
        year, week, _ = at.isocalendar()
        slot = (at.toordinal(), 0) if age < timedelta(days=30) else (year, week)
        recent = age < timedelta(days=1)
        if kept >= MOST or (not recent and slot in seen):
            drop.append(version_id)
            continue
        seen.add(slot)
        kept += 1
    return drop


async def before_save(session: AsyncSession, project: Project, user_id: uuid.UUID) -> None:
    """Call it while the project still holds the design that is about to be replaced."""
    now = datetime.now(UTC)
    newest = await snapshot_repo.newest(session, project.id)
    if not due(
        revision=project.revision,
        created=project.created_at,
        updated=project.updated_at,
        newest=newest,
        now=now,
    ):
        return
    await snapshot_repo.create(
        session,
        project_id=project.id,
        revision=project.revision,
        label="",
        reason="auto",
        document=project.document,
        created_by=user_id,
        changed_by=project.changed_by,
        # That is when it became what it is, not now.
        created_at=project.updated_at,
    )
    versions = await snapshot_repo.automatic(session, project.id)
    await snapshot_repo.drop(session, outgrown(versions, now))

"""SQL for published sites."""

import uuid
from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Blob,
    Organisation,
    Project,
    Publication,
    PublicationReport,
    PublicationVersion,
    PublishedFile,
    User,
)


async def of_project(
    session: AsyncSession, project_id: uuid.UUID, *, for_update: bool = False
) -> Publication | None:
    stmt = select(Publication).where(Publication.project_id == project_id)
    if for_update:
        # First the turn, then the row: a message takes them in that order as well.
        found = await session.scalar(
            select(Publication.id).where(Publication.project_id == project_id)
        )
        if found is not None:
            await hold(session, found)
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return await session.scalar(stmt)


async def by_name(session: AsyncSession, name: str) -> Publication | None:
    return await session.scalar(select(Publication).where(Publication.name == name))


async def on_show(session: AsyncSession, name: str) -> Publication | None:
    """Published, not taken down, and neither its project, owner nor organisation removed."""
    return await session.scalar(
        select(Publication)
        .join(Project, Project.id == Publication.project_id)
        .join(User, User.id == Project.owner_id)
        .outerjoin(Organisation, Organisation.id == Project.org_id)
        .where(
            Publication.name == name,
            Publication.live_number.is_not(None),
            Publication.blocked_at.is_(None),
            Project.deleted_at.is_(None),
            Organisation.deleted_at.is_(None),
            # A personal site goes with its owner's account; an organisation's stays.
            (Project.org_id.is_not(None)) | (User.deleted_at.is_(None)),
        )
        .execution_options(populate_existing=True)  # as it is now, also when asked again
    )


async def hold(session: AsyncSession, publication_id: uuid.UUID) -> None:
    """Whoever else holds the site or wants to change it waits until this transaction ends. Readers
    do not. No lock of the row: the publishing server may not change it, and so may not lock it."""
    key = func.hashtextextended(f"publication:{publication_id}", 0)
    await session.execute(select(func.pg_advisory_xact_lock(key)))


async def versions(session: AsyncSession, publication_id: uuid.UUID) -> list[PublicationVersion]:
    """Newest first."""
    stmt = (
        select(PublicationVersion)
        .where(PublicationVersion.publication_id == publication_id)
        .order_by(PublicationVersion.number.desc())
    )
    return list((await session.scalars(stmt)).all())


async def version(
    session: AsyncSession, publication_id: uuid.UUID, number: int
) -> PublicationVersion | None:
    return await session.scalar(
        select(PublicationVersion).where(
            PublicationVersion.publication_id == publication_id,
            PublicationVersion.number == number,
        )
    )


async def set_reports_org(
    session: AsyncSession, publication_id: uuid.UUID, org_id: uuid.UUID
) -> None:
    await session.execute(
        update(PublicationReport)
        .where(PublicationReport.publication_id == publication_id)
        .values(org_id=org_id)
    )


async def with_pictures(session: AsyncSession, ids: list[uuid.UUID]) -> set[uuid.UUID]:
    """Which of these versions hold a picture."""
    stmt = (
        select(PublishedFile.version_id)
        .join(Blob, Blob.id == PublishedFile.blob_id)
        .where(PublishedFile.version_id.in_(ids), Blob.mime.startswith("image/"))
        .distinct()
    )
    return set((await session.scalars(stmt)).all())


async def delete_versions(session: AsyncSession, ids: list[uuid.UUID]) -> None:
    await session.execute(delete(PublicationVersion).where(PublicationVersion.id.in_(ids)))


async def file(
    session: AsyncSession, version_id: uuid.UUID, path: str
) -> tuple[Blob, PublishedFile] | None:
    row = (
        await session.execute(
            select(Blob, PublishedFile)
            .join(PublishedFile, PublishedFile.blob_id == Blob.id)
            .where(PublishedFile.version_id == version_id, PublishedFile.path == path)
        )
    ).first()
    return (row[0], row[1]) if row else None


async def user_names(session: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    if not ids:
        return {}
    stmt = select(User.id, User.display_name).where(User.id.in_(ids))
    return {row.id: row.display_name for row in await session.execute(stmt)}


async def open_reports(session: AsyncSession, publication_id: uuid.UUID) -> int:
    stmt = select(func.count()).where(
        PublicationReport.publication_id == publication_id,
        PublicationReport.resolved_at.is_(None),
    )
    return int(await session.scalar(stmt) or 0)


async def all_open_reports(session: AsyncSession) -> list[tuple[PublicationReport, str]]:
    stmt = (
        select(PublicationReport, Publication.name)
        .join(Publication, Publication.id == PublicationReport.publication_id)
        .where(PublicationReport.resolved_at.is_(None))
        .order_by(PublicationReport.created_at)
    )
    return [(r, name) for r, name in (await session.execute(stmt)).all()]


async def resolve_reports(session: AsyncSession, publication_id: uuid.UUID, now: datetime) -> None:
    stmt = select(PublicationReport).where(
        PublicationReport.publication_id == publication_id,
        PublicationReport.resolved_at.is_(None),
    )
    for report in (await session.scalars(stmt)).all():
        report.resolved_at = now


async def files(session: AsyncSession, version_id: uuid.UUID) -> list[tuple[Blob, str]]:
    stmt = (
        select(Blob, PublishedFile.path)
        .join(PublishedFile, PublishedFile.blob_id == Blob.id)
        .where(PublishedFile.version_id == version_id)
    )
    return [(blob, path) for blob, path in (await session.execute(stmt)).all()]

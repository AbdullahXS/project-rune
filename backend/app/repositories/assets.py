import uuid
from collections.abc import Collection

from sqlalchemy import delete, exists, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Blob, Project, ProjectAsset, Resource, ResourceUsage, Workspace


def _tenant(org_id: uuid.UUID | None, user_id: uuid.UUID | None):
    return Blob.org_id == org_id if org_id else Blob.user_id == user_id


async def get_blob(
    session: AsyncSession, org_id: uuid.UUID | None, user_id: uuid.UUID | None, sha256: str
) -> Blob | None:
    return await session.scalar(select(Blob).where(_tenant(org_id, user_id), Blob.sha256 == sha256))


async def touch(
    session: AsyncSession, org_id: uuid.UUID | None, user_id: uuid.UUID | None, sha256: str
) -> Blob | None:
    """The existing blob, locked for this transaction and marked as in use now. Waits for a
    garbage collection of it to finish, then finds nothing."""
    return await session.scalar(
        update(Blob)
        .where(_tenant(org_id, user_id), Blob.sha256 == sha256)
        .values(touched_at=func.now())
        .returning(Blob)
    )


async def insert_blob(session: AsyncSession, **values) -> None:
    """Concurrent identical uploads are fine: the first row wins."""
    await session.execute(insert(Blob).values(id=uuid.uuid4(), **values).on_conflict_do_nothing())


async def link(
    session: AsyncSession, org_id: uuid.UUID | None, project_id: uuid.UUID, blob_id: uuid.UUID
) -> None:
    await session.execute(
        insert(ProjectAsset)
        .values(id=uuid.uuid4(), org_id=org_id, project_id=project_id, blob_id=blob_id)
        .on_conflict_do_nothing()
    )


async def project_blob(session: AsyncSession, project_id: uuid.UUID, sha256: str) -> Blob | None:
    return await session.scalar(
        select(Blob)
        .join(ProjectAsset, ProjectAsset.blob_id == Blob.id)
        .where(ProjectAsset.project_id == project_id, Blob.sha256 == sha256)
    )


async def linked_shas(session: AsyncSession, project_id: uuid.UUID) -> set[str]:
    stmt = (
        select(Blob.sha256)
        .join(ProjectAsset, ProjectAsset.blob_id == Blob.id)
        .where(ProjectAsset.project_id == project_id)
    )
    return set((await session.scalars(stmt)).all())


async def project_links(
    session: AsyncSession, project_id: uuid.UUID
) -> list[tuple[ProjectAsset, Blob]]:
    stmt = (
        select(ProjectAsset, Blob)
        .join(Blob, Blob.id == ProjectAsset.blob_id)
        .where(ProjectAsset.project_id == project_id)
    )
    return [(a, b) for a, b in (await session.execute(stmt)).all()]


async def blobs_by_sha(
    session: AsyncSession,
    org_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    shas: Collection[str],
) -> list[Blob]:
    stmt = select(Blob).where(_tenant(org_id, user_id), Blob.sha256.in_(shas))
    return list((await session.scalars(stmt)).all())


async def blob_used_in_workspaces(
    session: AsyncSession, blob_id: uuid.UUID, workspace_ids: list[uuid.UUID]
) -> bool:
    return bool(
        await session.scalar(
            select(
                exists().where(
                    ProjectAsset.blob_id == blob_id,
                    Project.id == ProjectAsset.project_id,
                    Project.workspace_id.in_(workspace_ids),
                    Project.deleted_at.is_(None),
                )
            )
        )
    )


async def workspace_org(session: AsyncSession, workspace_id: uuid.UUID) -> uuid.UUID | None:
    return await session.scalar(select(Workspace.org_id).where(Workspace.id == workspace_id))


async def drop_stale_usages(
    session: AsyncSession, org_id: uuid.UUID, project_id: uuid.UUID, shas: Collection[str]
) -> None:
    still_used = (
        select(Resource.id)
        .join(Blob, Blob.id == Resource.blob_id)
        .where(Resource.org_id == org_id, Blob.sha256.in_(shas))
    )
    await session.execute(
        delete(ResourceUsage).where(
            ResourceUsage.org_id == org_id,
            ResourceUsage.project_id == project_id,
            ResourceUsage.resource_id.not_in(still_used),
        )
    )


async def add_usage(
    session: AsyncSession, org_id: uuid.UUID, resource_id: uuid.UUID, project_id: uuid.UUID
) -> None:
    await session.execute(
        insert(ResourceUsage)
        .values(id=uuid.uuid4(), org_id=org_id, resource_id=resource_id, project_id=project_id)
        .on_conflict_do_nothing()
    )

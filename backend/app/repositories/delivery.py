import uuid
from collections.abc import Collection
from datetime import datetime

from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Blob, Client, Delivery, DeliveryEvent, DeliveryItem, Project, Workspace


async def items(session: AsyncSession, delivery_id: uuid.UUID) -> list[tuple[DeliveryItem, Blob]]:
    stmt = (
        select(DeliveryItem, Blob)
        .join(Blob, Blob.id == DeliveryItem.blob_id)
        .where(DeliveryItem.delivery_id == delivery_id)
        .order_by(DeliveryItem.created_at, DeliveryItem.id)
    )
    return [(i, b) for i, b in (await session.execute(stmt)).all()]


async def events(session: AsyncSession, delivery_id: uuid.UUID) -> list[DeliveryEvent]:
    stmt = select(DeliveryEvent).where(DeliveryEvent.delivery_id == delivery_id)
    stmt = stmt.order_by(DeliveryEvent.created_at, DeliveryEvent.id)
    return list((await session.scalars(stmt)).all())


async def link_event(
    session: AsyncSession, delivery_id: uuid.UUID, link_id: uuid.UUID, kind: str
) -> DeliveryEvent | None:
    return await session.scalar(
        select(DeliveryEvent)
        .where(
            DeliveryEvent.delivery_id == delivery_id,
            DeliveryEvent.link_id == link_id,
            DeliveryEvent.kind == kind,
        )
        .limit(1)
    )


async def list_deliveries(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    status: str | None,
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Delivery]:
    stmt = select(Delivery).where(
        Delivery.org_id == org_id, Delivery.workspace_id.in_(workspace_ids)
    )
    if status:
        stmt = stmt.where(Delivery.status == status)
    if after:
        stmt = stmt.where(tuple_(Delivery.created_at, Delivery.id) < tuple_(*after))
    stmt = stmt.order_by(Delivery.created_at.desc(), Delivery.id.desc()).limit(limit)
    return list((await session.scalars(stmt)).all())


async def project_names(
    session: AsyncSession, org_id: uuid.UUID, project_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, str]:
    stmt = select(Project.id, Project.name).where(
        Project.org_id == org_id, Project.id.in_(project_ids)
    )
    return {row.id: row.name for row in (await session.execute(stmt)).all()}


async def client_name(session: AsyncSession, workspace_id: uuid.UUID) -> str:
    """The client behind a workspace; internal workspaces use the workspace name."""
    stmt = (
        select(Client.name, Workspace.name)
        .select_from(Workspace)
        .outerjoin(Client, Client.id == Workspace.client_id)
        .where(Workspace.id == workspace_id)
    )
    row = (await session.execute(stmt)).first()
    return (row[0] or row[1]) if row else ""

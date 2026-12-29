import uuid
from collections.abc import Collection
from datetime import UTC, date, datetime

from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Blob,
    Client,
    Delivery,
    DeliveryContent,
    DeliveryEvent,
    DeliveryItem,
    Project,
    ShareLink,
    Workspace,
)


async def items(session: AsyncSession, delivery_id: uuid.UUID) -> list[tuple[DeliveryItem, Blob]]:
    stmt = (
        select(DeliveryItem, Blob)
        .join(Blob, Blob.id == DeliveryItem.blob_id)
        .where(DeliveryItem.delivery_id == delivery_id)
        .order_by(DeliveryItem.created_at, DeliveryItem.id)
    )
    return [(i, b) for i, b in (await session.execute(stmt)).all()]


async def by_id(session: AsyncSession, delivery_id: uuid.UUID) -> Delivery | None:
    return await session.get(Delivery, delivery_id)


async def licences_due(session: AsyncSession, until: date, limit: int) -> list[DeliveryItem]:
    """Files clients have, with a licence that ends by then and that nobody was told about."""
    stmt = (
        select(DeliveryItem)
        .join(Delivery, Delivery.id == DeliveryItem.delivery_id)
        .where(
            Delivery.status == "sent",
            DeliveryItem.licence_until <= until,
            DeliveryItem.licence_told.is_distinct_from(DeliveryItem.licence_until),
            DeliveryItem.replaced_by.is_(None),
        )
        .order_by(DeliveryItem.licence_until, DeliveryItem.id)
        .limit(limit)
        .with_for_update(of=DeliveryItem, skip_locked=True)
    )
    return list((await session.scalars(stmt)).all())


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


async def successor(
    session: AsyncSession, delivery: Delivery, for_links: bool = False
) -> Delivery | None:
    """The newest sent delivery that names this one as what it replaces."""
    stmt = select(Delivery).where(
        Delivery.org_id == delivery.org_id,
        Delivery.replaces_id == delivery.id,
        Delivery.status == "sent",
    )
    if for_links:
        stmt = stmt.where(Delivery.old_links)
    return await session.scalar(stmt.order_by(Delivery.sent_at.desc(), Delivery.id).limit(1))


async def with_hash(
    session: AsyncSession, org_id: uuid.UUID, workspace_ids: Collection[uuid.UUID], sha256: str
) -> list[tuple[Delivery, DeliveryItem | None]]:
    """Files, and whole downloads (item None), with these bytes. Newest sent first."""
    visible = (Delivery.org_id == org_id, Delivery.workspace_id.in_(workspace_ids))
    files = (
        select(Delivery, DeliveryItem)
        .join(DeliveryItem, DeliveryItem.delivery_id == Delivery.id)
        .join(Blob, Blob.id == DeliveryItem.blob_id)
        .where(*visible, Blob.sha256 == sha256)
    )
    downloads = (
        select(Delivery)
        .join(Blob, Blob.id == Delivery.archive_blob_id)
        .where(*visible, Blob.sha256 == sha256)
    )
    found = [(d, i) for d, i in (await session.execute(files.limit(200))).all()]
    found += [(d, None) for d in (await session.scalars(downloads.limit(20))).all()]
    oldest = datetime.min.replace(tzinfo=UTC)
    # Sent ones first, the newest of them on top; drafts after.
    return sorted(found, key=lambda f: (f[0].sent_at or oldest, f[0].created_at), reverse=True)


async def contents(session: AsyncSession, item_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[dict]]:
    stmt = select(DeliveryContent).where(DeliveryContent.item_id.in_(item_ids))
    out: dict[uuid.UUID, list[dict]] = {}
    for row in (await session.scalars(stmt)).all():
        entry = {"kind": row.kind, "ref": row.ref, "print": row.print}
        entry |= {"label": row.label, "text": row.text}
        out.setdefault(row.item_id, []).append(entry)
    return out


async def still_reached(
    session: AsyncSession, org_id: uuid.UUID, delivery_id: uuid.UUID
) -> list[dict[str, str]]:
    """Whoever was sent this delivery by email and was not shut out since."""
    stmt = (
        select(ShareLink.recipient_name, ShareLink.recipient_email)
        .where(
            ShareLink.org_id == org_id,
            ShareLink.delivery_id == delivery_id,
            ShareLink.recipient_email != "",
            ShareLink.revoked_at.is_(None),
        )
        .order_by(ShareLink.created_at, ShareLink.id)
    )
    people = {email: name for name, email in (await session.execute(stmt)).all()}
    return [{"name": name, "email": email} for email, name in people.items()]

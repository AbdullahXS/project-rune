"""Every delivered file at once: found by what is in it, and compared with its design."""

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, Select, exists, func, or_, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import (
    Client,
    Delivery,
    DeliveryContent,
    DeliveryItem,
    Project,
    ShareLink,
    Workspace,
)


@dataclass(frozen=True)
class Filters:
    text: str | None = None
    colours: tuple[str, ...] | None = None  # as they are labelled
    font: str | None = None
    picture: str | None = None  # the print of its hash
    workspace_id: uuid.UUID | None = None
    client_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    recipient: str | None = None
    since: datetime | None = None
    until: datetime | None = None


def _sent(org_id: uuid.UUID, workspace_ids: Collection[uuid.UUID]) -> list[ColumnElement[bool]]:
    return [
        Delivery.org_id == org_id,
        Delivery.workspace_id.in_(workspace_ids),
        Delivery.status == "sent",
    ]


def _replaced() -> ColumnElement[bool]:
    later = aliased(Delivery)
    return or_(
        DeliveryItem.replaced_by.is_not(None),
        exists().where(later.replaces_id == Delivery.id, later.status == "sent"),
    )


def _has(kind: str, *where: ColumnElement[bool]) -> ColumnElement[bool]:
    return exists().where(
        DeliveryContent.item_id == DeliveryItem.id, DeliveryContent.kind == kind, *where
    )


def _narrow(stmt: Select, f: Filters) -> Select:
    if f.text:
        stmt = stmt.where(
            or_(
                _has("text", DeliveryContent.text.icontains(f.text, autoescape=True)),
                DeliveryItem.name.icontains(f.text, autoescape=True),
                DeliveryItem.path.icontains(f.text, autoescape=True),
                Delivery.title.icontains(f.text, autoescape=True),
            )
        )
    if f.colours is not None:
        stmt = stmt.where(_has("color", DeliveryContent.label.in_(f.colours)))
    if f.font:
        stmt = stmt.where(_has("font", DeliveryContent.label.icontains(f.font, autoescape=True)))
    if f.picture:
        stmt = stmt.where(_has("asset", DeliveryContent.print == f.picture))
    if f.workspace_id:
        stmt = stmt.where(Delivery.workspace_id == f.workspace_id)
    if f.client_id:
        stmt = stmt.where(Workspace.client_id == f.client_id)
    if f.project_id:
        stmt = stmt.where(DeliveryItem.project_id == f.project_id)
    if f.recipient:
        stmt = stmt.where(
            exists().where(
                ShareLink.delivery_id == Delivery.id,
                or_(
                    ShareLink.recipient_name.icontains(f.recipient, autoescape=True),
                    ShareLink.recipient_email.icontains(f.recipient, autoescape=True),
                ),
            )
        )
    if f.since:
        stmt = stmt.where(Delivery.sent_at >= f.since)
    if f.until:
        stmt = stmt.where(Delivery.sent_at < f.until)
    return stmt


def _rows() -> Select:
    """(delivery, item, client or workspace name, project name, project gone, replaced)"""
    return (
        select(
            Delivery,
            DeliveryItem,
            func.coalesce(Client.name, Workspace.name),
            Project.name,
            Project.id.is_(None) | Project.deleted_at.is_not(None),
            _replaced(),
        )
        .join(DeliveryItem, DeliveryItem.delivery_id == Delivery.id)
        .join(Workspace, Workspace.id == Delivery.workspace_id)
        .outerjoin(Client, Client.id == Workspace.client_id)
        .outerjoin(
            Project,
            (Project.id == DeliveryItem.project_id)
            & (Project.workspace_id == Delivery.workspace_id),
        )
    )


async def find(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    filters: Filters,
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Any]:
    stmt = _narrow(_rows().where(*_sent(org_id, workspace_ids)), filters)
    if after:
        stmt = stmt.where(tuple_(Delivery.sent_at, DeliveryItem.id) < tuple_(*after))
    stmt = stmt.order_by(Delivery.sent_at.desc(), DeliveryItem.id.desc()).limit(limit)
    return list((await session.execute(stmt)).all())


async def matches(
    session: AsyncSession, item_ids: list[uuid.UUID], filters: Filters, each: int = 3
) -> dict[uuid.UUID, list[dict[str, Any]]]:
    """Which content of each file was asked for, a few of each."""
    wanted = []
    kind, label = DeliveryContent.kind, DeliveryContent.label
    if filters.text:
        words = DeliveryContent.text.icontains(filters.text, autoescape=True)
        wanted.append((kind == "text") & words)
    if filters.colours is not None:
        wanted.append((kind == "color") & label.in_(filters.colours))
    if filters.font:
        wanted.append((kind == "font") & label.icontains(filters.font, autoescape=True))
    if filters.picture:
        wanted.append((kind == "asset") & (DeliveryContent.print == filters.picture))
    if not wanted or not item_ids:
        return {}
    place = func.row_number().over(
        partition_by=(DeliveryContent.item_id, kind), order_by=DeliveryContent.id
    )
    found = (
        select(DeliveryContent.item_id, kind, label, DeliveryContent.text, place.label("place"))
        .where(DeliveryContent.item_id.in_(item_ids), or_(*wanted))
        .subquery()
    )
    out: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for row in (await session.execute(select(found).where(found.c.place <= each))).all():
        out.setdefault(row.item_id, []).append(
            {"kind": row.kind, "label": row.label, "text": row.text}
        )
    return out


async def colours(
    session: AsyncSession, org_id: uuid.UUID, workspace_ids: Collection[uuid.UUID]
) -> list[str]:
    """Every colour that was ever delivered from these workspaces."""
    stmt = (
        select(DeliveryContent.label)
        .distinct()
        .join(DeliveryItem, DeliveryItem.id == DeliveryContent.item_id)
        .join(Delivery, Delivery.id == DeliveryItem.delivery_id)
        .where(
            DeliveryContent.org_id == org_id,
            DeliveryContent.kind == "color",
            *_sent(org_id, workspace_ids),
        )
    )
    return list((await session.scalars(stmt)).all())


async def recipients(
    session: AsyncSession, org_id: uuid.UUID, delivery_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, list[tuple[str, str]]]:
    stmt = (
        select(ShareLink.delivery_id, ShareLink.recipient_name, ShareLink.recipient_email)
        .where(ShareLink.org_id == org_id, ShareLink.delivery_id.in_(delivery_ids))
        .order_by(ShareLink.created_at, ShareLink.id)
    )
    out: dict[uuid.UUID, dict[tuple[str, str], None]] = {}
    for delivery_id, name, email in (await session.execute(stmt)).all():
        if name or email:
            out.setdefault(delivery_id, {})[(name, email)] = None
    return {k: list(v) for k, v in out.items()}


# Comparing with the design


def _comparable(org_id: uuid.UUID, workspace_ids: Collection[uuid.UUID]) -> list[Any]:
    return [
        *_sent(org_id, workspace_ids),
        DeliveryItem.snapshot_id.is_not(None),
        ~_replaced(),
        Project.workspace_id == Delivery.workspace_id,
        Project.deleted_at.is_(None),
    ]


async def unchecked(
    session: AsyncSession, org_id: uuid.UUID, workspace_ids: Collection[uuid.UUID]
) -> list[uuid.UUID]:
    """Designs that were saved since the files made from them were last compared."""
    stmt = (
        select(Project.id)
        .distinct()
        .join(DeliveryItem, DeliveryItem.project_id == Project.id)
        .join(Delivery, Delivery.id == DeliveryItem.delivery_id)
        .where(
            *_comparable(org_id, workspace_ids),
            DeliveryItem.checked_revision.is_distinct_from(Project.revision),
        )
        .order_by(Project.id)
    )
    return list((await session.scalars(stmt)).all())


async def to_compare(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    project_id: uuid.UUID,
    revision: int,
) -> list[tuple[uuid.UUID, dict[str, Any] | None]]:
    """(item, how it was made), with the rows left unlocked."""
    stmt = (
        select(DeliveryItem.id, DeliveryItem.recipe)
        .join(Delivery, Delivery.id == DeliveryItem.delivery_id)
        .join(Project, Project.id == DeliveryItem.project_id)
        .where(
            *_comparable(org_id, workspace_ids),
            Project.id == project_id,
            DeliveryItem.checked_revision.is_distinct_from(revision),
        )
        .order_by(DeliveryItem.id)
    )
    return [(a, b) for a, b in (await session.execute(stmt)).all()]


async def design(
    session: AsyncSession, org_id: uuid.UUID, project_id: uuid.UUID
) -> tuple[int, dict[str, Any]] | None:
    row = (
        await session.execute(
            select(Project.revision, Project.document).where(
                Project.org_id == org_id, Project.id == project_id
            )
        )
    ).first()
    return None if row is None else (row[0], row[1])


async def note(
    session: AsyncSession,
    item_id: uuid.UUID,
    revision: int,
    changes: list[dict[str, Any]],
    page_gone: bool,
) -> None:
    await session.execute(
        update(DeliveryItem)
        .where(DeliveryItem.id == item_id)
        .values(checked_revision=revision, checked_changes=changes, page_gone=page_gone)
        .execution_options(synchronize_session=False)
    )


async def outdated(
    session: AsyncSession,
    org_id: uuid.UUID,
    workspace_ids: Collection[uuid.UUID],
    project_id: uuid.UUID | None,
    limit: int,
) -> tuple[list[Any], int]:
    """Files that show something the design no longer does and that nobody called intended."""
    where = [
        *_comparable(org_id, workspace_ids),
        DeliveryItem.intended_at.is_(None),
        func.jsonb_array_length(DeliveryItem.checked_changes) > 0,
    ]
    if project_id is not None:
        where.append(Project.id == project_id)
    rows = _rows().where(*where)
    stmt = rows.order_by(Delivery.sent_at.desc(), DeliveryItem.created_at, DeliveryItem.id)
    found = list((await session.execute(stmt.limit(limit))).all())
    count = rows.with_only_columns(func.count(), maintain_column_froms=True)
    return found, int(await session.scalar(count) or 0)


async def open_drafts(
    session: AsyncSession, org_id: uuid.UUID, delivery_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, uuid.UUID]:
    """Deliveries whose newer version is being prepared, with that draft."""
    stmt = (
        select(Delivery.replaces_id, Delivery.id)
        .where(
            Delivery.org_id == org_id,
            Delivery.replaces_id.in_(delivery_ids),
            Delivery.status != "sent",
        )
        .order_by(Delivery.created_at)
    )
    return dict((await session.execute(stmt)).all())

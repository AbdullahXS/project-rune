"""Sending again: a draft that takes the place of a sent delivery.

Files to be made again are named in `Delivery.renewing` and made by the Studio from today's
design with the stored recipe. All others are carried over with the same bytes, so whoever opens
the old link finds everything. A carried file keeps the approval it was sent with, because that
approval was of exactly this file; a file made again needs a new one. Nothing is sent by itself.
"""

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.models import Delivery, DeliveryContent, DeliveryItem, Project, Review
from app.repositories import base as repo
from app.repositories import delivery as delivery_repo
from app.repositories import delivery_search as search_repo
from app.services import access, delivery_licences, delivery_service
from app.services.access import OrgContext
from app.services.activity_service import record_activity
from app.services.delivery_scope import Scope

MAX_FILES = 200
_COPIED = (
    "blob_id",
    "preview_blob_id",
    "original_name",
    "name",
    "format",
    "width",
    "height",
    "project_id",
    "review_id",
    "source_hash",
    "snapshot_id",
    "recipe",
    "materials",
    "created_at",
)


async def _carry(session: AsyncSession, draft: Delivery, old: DeliveryItem) -> None:
    copy = DeliveryItem(
        org_id=draft.org_id,
        delivery_id=draft.id,
        renews_id=old.id,
        carried=True,
        **{name: getattr(old, name) for name in _COPIED},
    )
    session.add(copy)
    await session.flush()
    stored = await repo.list_in_org(
        session, DeliveryContent, draft.org_id, DeliveryContent.item_id == old.id
    )
    for entry in stored:
        values = {k: getattr(entry, k) for k in ("kind", "ref", "print", "label", "text", "places")}
        session.add(DeliveryContent(org_id=draft.org_id, item_id=copy.id, **values))


async def _chosen(
    session: AsyncSession, ctx: OrgContext, item_ids: list[uuid.UUID]
) -> list[tuple[Delivery, list[DeliveryItem]]]:
    """The files asked for, by the delivery they were sent with. Deliveries are locked."""
    by_delivery: dict[uuid.UUID, list[DeliveryItem]] = {}
    for item_id in dict.fromkeys(item_ids):
        item = await repo.get_in_org(session, DeliveryItem, ctx.org_id, item_id)
        if item is None:
            raise access.not_found("Item not found")
        by_delivery.setdefault(item.delivery_id, []).append(item)
    out = []
    for delivery_id in sorted(by_delivery):
        delivery = await delivery_service.delivery_for(
            session, ctx, delivery_id, "edit", for_update=True
        )
        if delivery.status != "sent":
            raise access.not_found("Item not found")
        out.append((delivery, by_delivery[delivery_id]))
    return out


async def _check(session: AsyncSession, delivery: Delivery, items: list[DeliveryItem]) -> None:
    if await delivery_service.newest_version(session, delivery) is not None:
        raise AppError(
            409, "already_replaced", "A newer version was sent", {"delivery_id": str(delivery.id)}
        )
    drafts = await search_repo.open_drafts(session, delivery.org_id, [delivery.id])
    if delivery.id in drafts:
        raise AppError(
            409,
            "already_started",
            "A new version is already being prepared",
            {"delivery_id": str(delivery.id), "draft_id": str(drafts[delivery.id])},
        )
    for item in items:
        if delivery_service.export_of(item) is None:
            raise AppError(
                409, "no_source", "This file cannot be made again", {"item_id": str(item.id)}
            )
        await design_now(session, delivery, item)


async def design_now(session: AsyncSession, delivery: Delivery, item: DeliveryItem) -> Project:
    """The design a file is to be made from again, as it is today."""
    project = await repo.get_in_org(session, Project, item.org_id, item.project_id)
    if project is None or project.deleted_at or project.workspace_id != delivery.workspace_id:
        raise AppError(
            409,
            "no_source",
            "The design of this file is no longer there",
            {"item_id": str(item.id)},
        )
    if Scope.of(item.recipe).gone(project.document):
        raise AppError(
            409, "page_gone", "The page of this file was removed", {"item_id": str(item.id)}
        )
    return project


async def start(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, item_ids: list[uuid.UUID]
) -> list[dict[str, Any]]:
    """One draft for each delivery the files were sent with. All of them, or none."""
    ctx = await delivery_service.context(session, user_id, org_id)
    drafts = []
    for old, items in await _chosen(session, ctx, item_ids):
        await _check(session, old, items)
        renewing = {i.id for i in items}
        draft = await repo.add(
            session,
            Delivery(
                org_id=org_id,
                workspace_id=old.workspace_id,
                job_id=old.job_id,
                title=old.title,
                naming_pattern=old.naming_pattern,
                folder_pattern=old.folder_pattern,
                created_by=user_id,
                replaces_id=old.id,
                renewing=sorted(renewing),
            ),
        )
        for item, _ in await delivery_repo.items(session, old.id):
            if item.id not in renewing:
                await _carry(session, draft, item)
        await session.flush()
        await record_activity(
            session,
            org_id=org_id,
            actor_id=user_id,
            verb="delivery.created",
            object_type="delivery",
            object_id=draft.id,
            workspace_id=draft.workspace_id,
            meta={"title": draft.title},
        )
        drafts.append(await delivery_service.detail(session, draft))
    return drafts


async def approved_round(session: AsyncSession, project_id: uuid.UUID, org_id: uuid.UUID, now: str):
    """An approval that covers the design exactly as it is, if there is one."""
    rows = await repo.list_in_org(
        session,
        Review,
        org_id,
        Review.project_id == project_id,
        Review.status == "approved",
        Review.content_hash == now,
    )
    return rows[-1].id if rows else None


async def leave_out(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_id: uuid.UUID,
    item_id: uuid.UUID,
) -> dict[str, Any]:
    """The new version goes without this file after all."""
    ctx = await delivery_service.context(session, user_id, org_id)
    draft = await delivery_service.editable(session, ctx, delivery_id)
    if item_id not in draft.renewing:
        raise access.not_found("Item not found")
    draft.renewing = [i for i in draft.renewing if i != item_id]
    draft.status = "draft"
    await session.flush()
    return await delivery_service.detail(session, draft)


async def send_together(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    delivery_ids: list[uuid.UUID],
    *,
    override_reason: str,
    expires_in_days: int,
    old_links: bool,
    same_recipients: bool,
) -> list[tuple[Delivery, list[dict[str, Any]]]]:
    """Several drafts in one go, all of them or none.

    `same_recipients` writes to everyone the replaced version was sent to by email, unless
    their link was taken back since."""
    ctx = await delivery_service.context(session, user_id, org_id)
    chosen = sorted(set(delivery_ids))
    unapproved = []
    licences = []
    for delivery_id in chosen:
        draft = await delivery_service.editable(session, ctx, delivery_id)
        if draft.status == "draft":
            await delivery_service.make_ready(session, draft)
        unapproved += await delivery_service.unapproved(session, draft)
        rows = await delivery_repo.items(session, draft.id)
        licences += await delivery_licences.stopping(session, [i for i, _ in rows])
    if unapproved and not override_reason.strip():
        raise delivery_service.needs_reason(unapproved)
    if licences and not override_reason.strip():
        raise delivery_licences.needs_reason(licences)
    out = []
    for delivery_id in chosen:
        draft = await delivery_service.editable(session, ctx, delivery_id)
        people = []
        if same_recipients and draft.replaces_id is not None:
            people = await delivery_repo.still_reached(session, org_id, draft.replaces_id)
        out.append(
            await delivery_service.send(
                session,
                settings,
                user_id,
                org_id,
                delivery_id,
                people,
                override_reason,
                expires_in_days,
                old_links,
            )
        )
    return out

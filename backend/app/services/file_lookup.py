"""Which file is this: a hash, looked up in the deliveries the person may see, and nowhere else."""

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Delivery, DeliveryItem, Project, ProjectSnapshot, Review
from app.repositories import base as repo
from app.repositories import delivery as delivery_repo
from app.repositories import review as review_repo
from app.repositories import snapshots as snapshot_repo
from app.services import access, delivery_service
from app.services.access import OrgContext


async def _version(
    session: AsyncSession, ctx: OrgContext, delivery: Delivery, item: DeliveryItem
) -> dict[str, Any]:
    out: dict[str, Any] = {"project_name": None, "revision": None, "version_at": None}
    out["review_round"] = None
    project = None
    if item.project_id is not None:
        project = await repo.get_in_org(session, Project, ctx.org_id, item.project_id)
    if project is None or project.workspace_id != delivery.workspace_id:
        return out
    out["project_name"] = project.name
    if item.snapshot_id is not None:
        snapshot: ProjectSnapshot | None = await snapshot_repo.get(
            session, project.id, item.snapshot_id
        )
        if snapshot is not None:
            out["revision"], out["version_at"] = snapshot.revision, snapshot.created_at
    if item.approval_status == delivery_service.APPROVED and item.review_id is not None:
        review = await repo.get_in_org(session, Review, ctx.org_id, item.review_id)
        out["review_round"] = None if review is None else review.round
    return out


async def _newer(
    session: AsyncSession, delivery: Delivery, item: DeliveryItem | None
) -> dict[str, Any] | None:
    newest = await delivery_service.newest_version(session, delivery)
    later = None if newest is None else newest[0]
    if later is None and item is not None and item.replaced_by is not None:
        counterpart = await repo.get_in_org(
            session, DeliveryItem, delivery.org_id, item.replaced_by
        )
        if counterpart is not None:
            later = await repo.get_in_org(
                session, Delivery, delivery.org_id, counterpart.delivery_id
            )
    if later is None:
        return None
    return {"id": later.id, "title": later.title, "sent_at": later.sent_at}


async def find(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, sha256: str
) -> list[dict[str, Any]]:
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    workspaces = list(await access.workspace_levels(session, ctx))
    out = []
    states: dict[uuid.UUID, dict[uuid.UUID, Any]] = {}
    for delivery, item in await delivery_repo.with_hash(session, org_id, workspaces, sha256):
        links = await review_repo.links_for(session, org_id, delivery_id=delivery.id)
        people = {
            (link.recipient_name, link.recipient_email): None
            for link in links
            if link.recipient_name or link.recipient_email
        }
        entry: dict[str, Any] = {
            "delivery_id": delivery.id,
            "title": delivery.title,
            "status": delivery.status,
            "sent_at": delivery.sent_at,
            "item_id": None,
            "path": "",
            "recipients": [{"name": name, "email": email} for name, email in people],
            "project_name": None,
            "revision": None,
            "version_at": None,
            "review_round": None,
            "state": None,
            "newer": await _newer(session, delivery, item),
        }
        if item is not None:
            if delivery.id not in states:
                rows = await delivery_repo.items(session, delivery.id)
                states[delivery.id] = await delivery_service.states(session, delivery, rows)
            entry |= await _version(session, ctx, delivery, item)
            entry["item_id"], entry["path"] = item.id, item.path or item.name
            entry["state"] = states[delivery.id].get(item.id, (None, []))[0]
        out.append(entry)
    return out

"""Organisations and memberships. Membership changes lock the organisation row, so the
last-owner rule and role checks cannot be raced."""

import re
import secrets
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Membership, Organisation
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.services import access, entitlements, keeping, link_service, security_events
from app.services.access import ROLE_RANK, OrgContext
from app.services.activity_service import notify, record_activity
from app.services.security_events import security_event


def _slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "org"


async def create_organisation(
    session: AsyncSession,
    user_id: uuid.UUID,
    name: str,
    kind: str,
    profile: dict[str, Any],
) -> tuple[Organisation, str]:
    slug = _slugify(name)
    if await org_repo.slug_exists(session, slug):
        slug = f"{slug}-{secrets.token_hex(3)}"
    try:
        org = await repo.add(
            session,
            Organisation(name=name, slug=slug, kind=kind, profile=profile, created_by=user_id),
        )
    except IntegrityError as exc:
        await session.rollback()
        raise AppError(409, "slug_taken", "Please try again") from exc
    await repo.add(session, Membership(org_id=org.id, user_id=user_id, role="owner"))
    await record_activity(
        session,
        org_id=org.id,
        actor_id=user_id,
        verb="organisation.created",
        object_type="organisation",
        object_id=org.id,
    )
    return org, "owner"


async def list_organisations(
    session: AsyncSession, user_id: uuid.UUID
) -> list[tuple[Organisation, str]]:
    return await org_repo.list_orgs_for(session, user_id)


async def get_organisation(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> tuple[Organisation, str]:
    ctx = await access.authorize_org(session, user_id, org_id)
    return ctx.org, ctx.role


async def update_organisation(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, values: dict[str, Any]
) -> tuple[Organisation, str]:
    ctx = await access.authorize_org(session, user_id, org_id, "admin")
    if values:
        await repo.update(session, ctx.org, values)
    return ctx.org, ctx.role


async def delete_organisation(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> None:
    ctx = await access.authorize_org(session, user_id, org_id, "owner")
    await repo.update(session, ctx.org, keeping.deletion(session, datetime.now(UTC)))
    await security_events.record(session, org_id, user_id, "organisation.deleted")


# Memberships


async def list_members(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> list[Any]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    return await org_repo.list_members(session, org_id)


async def _locked(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, min_role: str
) -> OrgContext:
    """Lock first, then read roles: everything decided here is current until commit."""
    await access.authorize_org(session, user_id, org_id, min_role)
    await org_repo.get_org(session, org_id, for_update=True)
    return await access.authorize_org(session, user_id, org_id, min_role)


async def _target(session: AsyncSession, ctx: OrgContext, user_id: uuid.UUID) -> Membership:
    target = await org_repo.get_membership(session, ctx.org_id, user_id)
    if target is None:
        raise access.not_found("Member not found")
    if ROLE_RANK[target.role] > ctx.rank:
        raise access.forbidden("You cannot manage someone with a higher role")
    return target


async def _keep_an_owner(session: AsyncSession, org_id: uuid.UUID, target: Membership) -> None:
    if (
        target.role == "owner"
        and target.status == "active"
        and await org_repo.count_active_owners(session, org_id) <= 1
    ):
        raise AppError(409, "last_owner", "The organisation needs at least one active owner")


async def change_member(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    target_id: uuid.UUID,
    role: str | None,
    status: str | None,
) -> Any:
    ctx = await _locked(session, user_id, org_id, "admin")
    target = await _target(session, ctx, target_id)
    if role is not None and ROLE_RANK[role] > ctx.rank:
        raise access.forbidden("You cannot grant a role above your own")
    demoted = role is not None and role != "owner"
    if demoted or status == "suspended":
        await _keep_an_owner(session, org_id, target)
    values = {k: v for k, v in (("role", role), ("status", status)) if v is not None}
    new_role, new_status = role or target.role, status or target.status
    was_counted = target.role != "guest" and target.status == "active"
    if not was_counted and new_role != "guest" and new_status == "active":
        await entitlements.require_room(session, org_id, "members")
    if values:
        await repo.update(session, target, values)
        security_event(
            "membership_changed", org_id=org_id, user_id=user_id, target_id=target_id,
            role=values.get("role"), status=values.get("status"),
        )  # fmt: skip
        await record_activity(
            session,
            org_id=org_id,
            actor_id=user_id,
            verb="member.updated",
            object_type="user",
            object_id=target_id,
            meta=values,
        )
        await notify(
            session,
            user_ids=[target_id],
            org_id=org_id,
            kind="member.updated",
            title=f"Your membership of {ctx.org.name} changed",
        )
    member = (await org_repo.list_members(session, org_id, [target_id]))[0]
    if status == "suspended" and (
        links := await link_service.count_open(session, org_id, target_id)
    ):
        await link_service.tell_managers(session, org_id, target_id, member.display_name, links)
    return member


async def _remove(
    session: AsyncSession, ctx: OrgContext, target: Membership, verb: str, links: str | None
) -> None:
    """`links`: "end" closes what they made for clients. "keep" leaves it open. Without an answer
    it stays open too, and the owners and admins are told."""
    await _keep_an_owner(session, ctx.org_id, target)
    [member] = await org_repo.list_members(session, ctx.org_id, [target.user_id])
    if links == "end":
        count = await link_service.end_all_of(session, ctx.org_id, ctx.user_id, target.user_id)
    else:
        count = await link_service.count_open(session, ctx.org_id, target.user_id)
    await org_repo.remove_person(session, ctx.org_id, target.user_id)
    security_event(
        "membership_removed", org_id=ctx.org_id, user_id=ctx.user_id, target_id=target.user_id
    )
    await record_activity(
        session,
        org_id=ctx.org_id,
        actor_id=ctx.user_id,
        verb=verb,
        object_type="user",
        object_id=target.user_id,
        meta={"links": "ended" if links == "end" else "kept", "count": count} if count else None,
    )
    if count and links is None:
        await link_service.tell_managers(
            session, ctx.org_id, target.user_id, member.display_name, count
        )


async def remove_member(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    target_id: uuid.UUID,
    links: str | None = None,
) -> None:
    ctx = await _locked(session, user_id, org_id, "admin")
    await _remove(session, ctx, await _target(session, ctx, target_id), "member.removed", links)


async def leave(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> None:
    ctx = await _locked(session, user_id, org_id, "guest")
    await _remove(session, ctx, ctx.membership, "member.left", None)

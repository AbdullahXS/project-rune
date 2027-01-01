"""Plan limits, enforced on the server. Only *adding* is ever refused: reading and exporting
keep working when an organisation is over its limits."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.billing.plans import PLANS, Plan
from app.core.errors import AppError
from app.models import Organisation, Subscription
from app.repositories import billing as billing_repo
from app.repositories import blob_gc as usage_repo
from app.repositories import orgs as org_repo
from app.repositories import users as user_repo

ACTIVE = ("active", "trialing")


def effective_plan(subscription: Subscription | None, default: str, now: datetime) -> Plan:
    if subscription is None or subscription.status == "pending":
        return PLANS[default]
    paid = PLANS.get(subscription.plan, PLANS["free"])
    if subscription.status in ACTIVE:
        return paid
    # A failed payment keeps the plan for the grace period; a cancellation to the period's end.
    until = {
        "past_due": subscription.grace_until,
        "canceled": subscription.current_period_end,
    }.get(subscription.status)
    return paid if until and until > now else PLANS["free"]


async def plan_for(session: AsyncSession, org_id: uuid.UUID) -> Plan:
    settings = session.info.get("settings")
    default = settings.default_plan if settings else "unlimited"
    found = await billing_repo.subscription(session, org_id)
    return effective_plan(found, default, datetime.now(UTC))


def _refused(plan: Plan, limit: str, used: int | None, maximum: int | None) -> AppError:
    return AppError(
        402,
        "plan_limit",
        f"The {plan.name} plan does not allow this",
        {"plan": plan.name, "limit": limit, "used": used, "max": maximum},
    )


async def require_feature(session: AsyncSession, org: Organisation, feature: str) -> None:
    plan = await plan_for(session, org.id)
    if not getattr(plan, feature):
        raise _refused(plan, feature, None, None)


async def _used(session: AsyncSession, org_id: uuid.UUID, limit: str) -> int:
    if limit == "members":
        return await billing_repo.members(session, org_id)
    if limit == "clients":
        return await billing_repo.clients(session, org_id)
    if limit == "extensions":
        return await billing_repo.extensions(session, org_id)
    return (await usage_repo.org_usage(session, org_id))[0]


async def require_room(
    session: AsyncSession,
    org_id: uuid.UUID,
    limit: str,
    adding: int = 1,
    *,
    pending: bool = False,
) -> None:
    """Race-safe: holds the organisation row until the addition commits."""
    plan = await plan_for(session, org_id)
    maximum = getattr(plan, limit)
    if maximum is None:
        return
    await org_repo.get_org(session, org_id, for_update=True)
    used = await _used(session, org_id, limit)
    if pending:
        used += await billing_repo.pending_invitations(session, org_id)
    if used + adding > maximum:
        raise _refused(plan, limit, used, maximum)


async def summary(session: AsyncSession, org_id: uuid.UUID) -> dict[str, Any]:
    plan = await plan_for(session, org_id)
    usage = {
        name: {"used": await _used(session, org_id, name), "max": getattr(plan, name)}
        for name in ("members", "clients", "storage_bytes", "extensions")
    }
    return {
        "plan": plan.name,
        "usage": usage,
        "features": {"api": plan.api, "share_branding": plan.share_branding},
    }


def personal_limit(session: AsyncSession) -> int | None:
    settings = session.info.get("settings")
    return settings.personal_storage_bytes if settings else None


async def require_personal_room(session: AsyncSession, user_id: uuid.UUID, adding: int) -> None:
    """For what belongs to a person and no organisation. Race-safe in the same way: holds the
    row of the account until the addition commits."""
    maximum = personal_limit(session)
    if maximum is None:
        return
    await user_repo.lock(session, user_id)
    used = await usage_repo.personal_usage(session, user_id)
    if used + adding > maximum:
        raise AppError(402, "storage_full", "Your storage is full", {"used": used, "max": maximum})


async def personal_storage(session: AsyncSession, user_id: uuid.UUID) -> dict[str, int | None]:
    used = await usage_repo.personal_usage(session, user_id)
    return {"used": used, "max": personal_limit(session)}

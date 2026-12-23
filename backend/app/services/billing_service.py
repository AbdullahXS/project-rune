"""Subscriptions. State follows the provider's events, which may repeat or arrive out of order."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.billing.provider import BillingChange, BillingProvider
from app.billing.stripe import StripeBilling
from app.core.config import Settings
from app.core.errors import AppError
from app.models import Subscription, User
from app.repositories import base as repo
from app.repositories import billing as billing_repo
from app.repositories import orgs as org_repo
from app.services import access, entitlements
from app.services.security_events import security_event

GRACE = timedelta(days=7)


def provider_for(settings: Settings) -> BillingProvider | None:
    return StripeBilling(settings) if settings.billing_configured else None


def _require(settings: Settings, status: int = 409) -> BillingProvider:
    provider = provider_for(settings)
    if provider is None:
        raise AppError(status, "not_configured", "Billing is not configured on this server")
    return provider


async def plan_view(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, org_id: uuid.UUID
) -> dict[str, Any]:
    ctx = await access.authorize_org(session, user_id, org_id, "viewer")
    found = await billing_repo.subscription(session, org_id)
    provider = provider_for(settings)
    return {
        **await entitlements.summary(session, org_id),
        "billing": {
            "configured": provider is not None,
            "can_manage": ctx.role == "owner",
            "purchasable": sorted(provider.prices) if provider else [],
            "status": found.status if found else None,
            "current_period_end": found.current_period_end if found else None,
            "grace_until": found.grace_until if found else None,
        },
    }


async def checkout(
    session: AsyncSession, settings: Settings, user: User, org_id: uuid.UUID, plan: str
) -> str:
    await access.authorize_org(session, user.id, org_id, "owner")
    provider = _require(settings)
    found = await billing_repo.subscription(session, org_id)
    if found and found.status in (*entitlements.ACTIVE, "past_due"):
        raise AppError(409, "already_subscribed", "Change the plan in the billing portal")
    home = f"{settings.public_app_url.rstrip('/')}/settings/billing"
    await session.commit()  # no connection is held while the provider answers
    return await provider.checkout_url(
        org_id,
        plan,
        user.email,
        found.customer_id if found else "",
        f"{home}?checkout=done",
        f"{home}?checkout=cancelled",
    )


async def portal(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, org_id: uuid.UUID
) -> str:
    await access.authorize_org(session, user_id, org_id, "owner")
    provider = _require(settings)
    found = await billing_repo.subscription(session, org_id)
    if found is None or not found.customer_id:
        raise AppError(409, "no_subscription", "There is no subscription to manage")
    home = f"{settings.public_app_url.rstrip('/')}/settings/billing"
    await session.commit()
    return await provider.portal_url(found.customer_id, home)


async def handle_event(
    session: AsyncSession, settings: Settings, body: bytes, signature: str
) -> None:
    change = _require(settings, 404).parse_event(body, signature)
    if change is None or not await billing_repo.remember_event(session, change.event_id):
        return
    org_id = change.org_id
    if org_id is None and change.customer_id:
        org_id = await billing_repo.org_of_customer(session, change.customer_id)
    # The organisation row serialises events that arrive together.
    if org_id is None or await org_repo.get_org(session, org_id, for_update=True) is None:
        return
    await _apply(session, org_id, change)


async def _apply(session: AsyncSession, org_id: uuid.UUID, change: BillingChange) -> None:
    now = datetime.now(UTC)
    row = await billing_repo.subscription(session, org_id, for_update=True)
    if change.kind == "payment_failed":
        # Grace is for a subscription that was being paid: never for one that is unpaid from
        # the start, has ended, or is not the current one.
        if row is None or row.status not in (*entitlements.ACTIVE, "past_due"):
            return
        if change.subscription_id and row.subscription_id != change.subscription_id:
            return
    if row is None:
        row = await repo.add(
            session,
            Subscription(
                org_id=org_id,
                plan=change.plan or "free",
                status="pending",
                customer_id=change.customer_id,
            ),
        )
    if change.kind == "checkout":
        # Says who the customer is; the subscription events say what they have.
        row.customer_id = change.customer_id or row.customer_id
        row.subscription_id = row.subscription_id or change.subscription_id
        return
    if change.created < row.last_event_at:
        return  # older than what we already applied
    if change.kind == "payment_failed":
        row.status = "past_due"
        row.grace_until = row.grace_until or now + GRACE
    else:
        other = row.subscription_id and change.subscription_id != row.subscription_id
        if other and change.status == "canceled":
            return  # an earlier subscription ending does not end the current one
        row.customer_id = change.customer_id or row.customer_id
        row.subscription_id = change.subscription_id
        row.plan = change.plan or row.plan
        row.status = change.status or row.status
        row.current_period_end = change.period_end or row.current_period_end
        if row.status == "past_due":
            row.grace_until = row.grace_until or now + GRACE
        else:
            row.grace_until = None
    row.last_event_at, row.updated_at = change.created, now
    security_event("subscription_changed", org_id=org_id, status=row.status, plan=row.plan)

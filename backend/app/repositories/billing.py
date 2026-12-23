import uuid

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    BillingEvent,
    Client,
    ExtensionInstall,
    Invitation,
    Membership,
    Subscription,
)


async def subscription(
    session: AsyncSession, org_id: uuid.UUID, *, for_update: bool = False
) -> Subscription | None:
    stmt = select(Subscription).where(Subscription.org_id == org_id)
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return await session.scalar(stmt)


async def org_of_customer(session: AsyncSession, customer_id: str) -> uuid.UUID | None:
    return await session.scalar(
        select(Subscription.org_id).where(Subscription.customer_id == customer_id).limit(1)
    )


async def remember_event(session: AsyncSession, event_id: str) -> bool:
    """False when it was already handled."""
    found = await session.scalar(
        insert(BillingEvent).values(id=event_id).on_conflict_do_nothing().returning(BillingEvent.id)
    )
    return found is not None


async def _count(session: AsyncSession, model, *where) -> int:
    return await session.scalar(select(func.count()).select_from(model).where(*where)) or 0


async def members(session: AsyncSession, org_id: uuid.UUID) -> int:
    return await _count(
        session,
        Membership,
        Membership.org_id == org_id,
        Membership.status == "active",
        Membership.role != "guest",
    )


async def pending_invitations(session: AsyncSession, org_id: uuid.UUID) -> int:
    return await _count(
        session,
        Invitation,
        Invitation.org_id == org_id,
        Invitation.role != "guest",
        Invitation.accepted_at.is_(None),
        Invitation.revoked_at.is_(None),
        Invitation.expires_at > func.now(),
    )


async def clients(session: AsyncSession, org_id: uuid.UUID) -> int:
    return await _count(session, Client, Client.org_id == org_id)


async def extensions(session: AsyncSession, org_id: uuid.UUID) -> int:
    return await _count(session, ExtensionInstall, ExtensionInstall.org_id == org_id)

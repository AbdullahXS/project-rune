import uuid

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Client,
    Delivery,
    Invitation,
    Job,
    Membership,
    Project,
    Resource,
    Review,
    UserMfa,
)


async def organisation(session: AsyncSession, org_id: uuid.UUID) -> dict[str, bool]:
    checks = {
        "client": exists().where(Client.org_id == org_id),
        "teammate": exists().where(Membership.org_id == org_id, Membership.role != "owner")
        | exists().where(Invitation.org_id == org_id, Invitation.revoked_at.is_(None)),
        "project": exists().where(Project.org_id == org_id),
        "resource": exists().where(Resource.org_id == org_id),
        "job": exists().where(Job.org_id == org_id),
        "review": exists().where(Review.org_id == org_id),
        "delivery": exists().where(Delivery.org_id == org_id, Delivery.status == "sent"),
    }
    row = (await session.execute(select(*(c.label(k) for k, c in checks.items())))).one()
    return dict(row._mapping)


async def has_mfa(session: AsyncSession, user_id: uuid.UUID) -> bool:
    stmt = select(exists().where(UserMfa.user_id == user_id, UserMfa.enabled_at.is_not(None)))
    return bool(await session.scalar(stmt))

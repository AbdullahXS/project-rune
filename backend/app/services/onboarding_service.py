"""Which setup steps are done, read from the data itself; nothing to keep in step."""

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.repositories import onboarding as onboarding_repo
from app.services import access


def _steps(done: dict[str, bool]) -> list[dict[str, Any]]:
    return [{"id": name, "done": value} for name, value in done.items()]


async def state(session: AsyncSession, user: User, org_id: uuid.UUID) -> dict[str, Any]:
    # Before the tenant role: two-step settings are not tenant data.
    mine = {
        "verify_email": user.email_verified_at is not None,
        "two_step": await onboarding_repo.has_mfa(session, user.id),
    }
    await access.authorize_org(session, user.id, org_id, "viewer")
    theirs = await onboarding_repo.organisation(session, org_id)
    return {
        "organisation": _steps(theirs),
        "you": _steps(mine),
        "complete": all(theirs.values()),
    }

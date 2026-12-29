"""Who can be named on production work: active, non-guest members who can see the workspace."""

import uuid
from collections.abc import Iterable

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Workspace
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import production as production_repo
from app.repositories import workspaces as workspace_repo
from app.services import access
from app.services.access import OrgContext


async def who_can_see(
    session: AsyncSession,
    ctx: OrgContext,
    workspace_id: uuid.UUID,
    user_ids: Iterable[uuid.UUID],
    *,
    guests: bool = False,
) -> set[uuid.UUID]:
    """The subset of `user_ids` allowed to see this workspace."""
    workspace = await repo.get_in_org(session, Workspace, ctx.org_id, workspace_id)
    seen: set[uuid.UUID] = set()
    for user_id in set(user_ids):
        membership = await org_repo.get_membership(session, ctx.org_id, user_id)
        if workspace is None or membership is None or membership.status != "active":
            continue
        if membership.role == "guest" and not guests:
            continue
        grant = await workspace_repo.get_grant(session, ctx.org_id, workspace_id, user_id)
        theirs = OrgContext(ctx.org, membership, user_id)
        if access.level_for(theirs, workspace, grant.level if grant else None):
            seen.add(user_id)
    return seen


async def staff_of(
    session: AsyncSession, ctx: OrgContext, workspace: Workspace
) -> list[tuple[uuid.UUID, str]]:
    """Everybody of the organisation, without guests, who can see this workspace, by name."""
    grants = await workspace_repo.grants_in(session, ctx.org_id, workspace.id)
    return [
        (m.user_id, name)
        for m, name in await production_repo.staff(session, ctx.org_id)
        if access.level_for(OrgContext(ctx.org, m, m.user_id), workspace, grants.get(m.user_id))
    ]


async def require_people(
    session: AsyncSession,
    ctx: OrgContext,
    workspace_id: uuid.UUID,
    user_ids: Iterable[uuid.UUID],
) -> None:
    wanted = set(user_ids)
    if wanted - await who_can_see(session, ctx, workspace_id, wanted):
        raise access.not_found("Member not found")

"""The single place where authorisation is decided (ADR-0016 items 4-5).

Rules: unknown and forbidden ids answer 404; a visible object with too little role answers 403.
Every `authorize_*` call for an organisation also drops the transaction to the RLS role.

Roles: owner > admin > manager > creator > viewer, plus guest (only granted workspaces).
Workspace levels: view < comment < edit.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Membership, Organisation, Project, Workspace
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import projects as project_repo
from app.repositories import workspaces as workspace_repo

ROLE_RANK = {"guest": 0, "viewer": 1, "creator": 2, "manager": 3, "admin": 4, "owner": 5}
LEVEL_RANK = {"view": 1, "comment": 2, "edit": 3}


def not_found(what: str = "Not found") -> AppError:
    return AppError(404, "not_found", what)


def forbidden(message: str = "You do not have permission to do this") -> AppError:
    return AppError(403, "forbidden", message)


@dataclass(frozen=True)
class OrgContext:
    org: Organisation
    membership: Membership
    user_id: uuid.UUID

    @property
    def org_id(self) -> uuid.UUID:
        return self.org.id

    @property
    def role(self) -> str:
        return self.membership.role

    @property
    def rank(self) -> int:
        return ROLE_RANK[self.membership.role]

    @property
    def is_guest(self) -> bool:
        return self.membership.role == "guest"

    def at_least(self, role: str) -> bool:
        return self.rank >= ROLE_RANK[role]


def require_role(ctx: OrgContext, role: str) -> None:
    if not ctx.at_least(role):
        raise forbidden()


async def set_tenant(session: AsyncSession, org_id: uuid.UUID) -> None:
    await org_repo.set_tenant(session, org_id)


async def authorize_org(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    min_role: str = "guest",
    *,
    tenant: bool = True,
) -> OrgContext:
    """404 for unknown, deleted, non-member and suspended alike; 403 for too little role.

    `tenant=False` keeps the system role, for operations that also touch personal rows.
    """
    org = await org_repo.get_org(session, org_id)
    membership = await org_repo.get_membership(session, org_id, user_id) if org else None
    if org is None or membership is None or membership.status != "active":
        raise not_found("Organisation not found")
    ctx = OrgContext(org, membership, user_id)
    require_role(ctx, min_role)
    if tenant:
        await set_tenant(session, org_id)
    return ctx


def level_for(ctx: OrgContext, workspace: Workspace, grant: str | None) -> str | None:
    """Effective level of this member in this workspace; None means invisible."""
    if ctx.at_least("manager"):
        return "edit"
    if ctx.role == "guest":
        return grant
    if workspace.restricted and grant is None:
        return None
    if ctx.role == "creator":
        return grant if workspace.restricted else "edit"
    # viewer: never edits; a grant can raise them to commenting
    return "comment" if grant and LEVEL_RANK[grant] >= LEVEL_RANK["comment"] else "view"


async def workspace_levels(session: AsyncSession, ctx: OrgContext) -> dict[uuid.UUID, str]:
    """Every workspace the member can see, with their level. Use it to filter listings."""
    grants = await workspace_repo.grants_for_user(session, ctx.org_id, ctx.user_id)
    levels = {}
    for workspace in await repo.list_in_org(session, Workspace, ctx.org_id):
        level = level_for(ctx, workspace, grants.get(workspace.id))
        if level is not None:
            levels[workspace.id] = level
    return levels


async def authorize_workspace(
    session: AsyncSession,
    ctx: OrgContext,
    workspace_id: uuid.UUID,
    level: str = "view",
) -> tuple[Workspace, str]:
    """Anything above `view` is a write and is refused (409) on an archived workspace."""
    workspace = await repo.get_in_org(session, Workspace, ctx.org_id, workspace_id)
    held = None
    if workspace is not None:
        grant = await workspace_repo.get_grant(session, ctx.org_id, workspace_id, ctx.user_id)
        held = level_for(ctx, workspace, grant.level if grant else None)
    if workspace is None or held is None:
        raise not_found("Workspace not found")
    if LEVEL_RANK[held] < LEVEL_RANK[level]:
        raise forbidden()
    if workspace.archived_at is not None and level != "view":
        raise AppError(409, "workspace_archived", "This workspace is archived")
    return workspace, held


async def authorize_library(
    session: AsyncSession,
    ctx: OrgContext,
    workspace_id: uuid.UUID | None,
    level: str = "view",
) -> None:
    """Library objects live in a workspace or (workspace_id null) organisation-wide.

    Organisation-wide: invisible to guests, readable by members, editable from creator up.
    """
    if workspace_id is not None:
        await authorize_workspace(session, ctx, workspace_id, level)
        return
    if ctx.is_guest:
        raise not_found()
    if level == "edit":
        require_role(ctx, "creator")


async def authorize_project(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, level: str = "view"
) -> tuple[Project, OrgContext | None]:
    """Personal project: owner only, context None. Organisation project: workspace access."""
    project = await project_repo.get_live(session, project_id)
    if project is None:
        raise not_found("Project not found")
    if project.org_id is None:
        if project.owner_id != user_id:
            raise not_found("Project not found")
        return project, None
    try:
        ctx = await authorize_org(session, user_id, project.org_id)
        await authorize_workspace(session, ctx, project.workspace_id, level)
    except AppError as exc:
        if exc.status_code == 404:
            raise not_found("Project not found") from exc
        raise
    return project, ctx

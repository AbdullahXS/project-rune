"""The single place where authorisation is decided (ADR-0016 items 4-5).

Rules: unknown and forbidden ids answer 404; a visible object with too little role answers 403.
Every `authorize_*` call for an organisation also drops the transaction to the RLS role.

Roles: owner > admin > manager > creator > viewer, plus guest (only granted workspaces).
Workspace levels: view < comment < edit.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.errors import AppError
from app.models import (
    Delivery,
    Membership,
    Organisation,
    Project,
    Publication,
    Review,
    ShareLink,
    Workspace,
)
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import projects as project_repo
from app.repositories import publications as publication_repo
from app.repositories import review as review_repo
from app.repositories import workspaces as workspace_repo
from app.services.security_events import security_event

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
    # Set when an API key or extension is restricted to some workspaces.
    limit: frozenset[uuid.UUID] | None = None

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

    @property
    def sees_org_wide(self) -> bool:
        """Library items and activity that belong to no workspace."""
        return not self.is_guest and self.limit is None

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
        if org is not None:
            security_event("organisation_access_denied", org_id=org_id, user_id=user_id)
        raise not_found("Organisation not found")
    ctx = OrgContext(org, membership, user_id, session.info.get("workspace_limit"))
    require_role(ctx, min_role)
    if tenant:
        await set_tenant(session, org_id)
    return ctx


def level_for(ctx: OrgContext, workspace: Workspace, grant: str | None) -> str | None:
    """Effective level of this member in this workspace; None means invisible."""
    if ctx.limit is not None and workspace.id not in ctx.limit:
        return None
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
    if not ctx.sees_org_wide:
        raise not_found()
    if level == "edit":
        require_role(ctx, "creator")


def require_staff(ctx: OrgContext) -> None:
    """Production data (jobs, tasks, discussion, deliveries) is internal: never for guests."""
    require_role(ctx, "viewer")


async def authorize_row[T](
    session: AsyncSession,
    ctx: OrgContext,
    model: type[T],
    row_id: uuid.UUID,
    level: str = "view",
    *,
    what: str = "Not found",
    for_update: bool = False,
) -> T:
    """An organisation row that lives in a workspace: fetched by (org, id), then checked."""
    row = await repo.get_in_org(session, model, ctx.org_id, row_id, for_update=for_update)
    if row is None:
        raise not_found(what)
    try:
        await authorize_workspace(session, ctx, row.workspace_id, level)  # type: ignore[attr-defined]
    except AppError as exc:
        if exc.status_code == 404:
            raise not_found(what) from exc
        raise
    return row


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


async def authorize_publishing(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, *, change: bool
) -> tuple[Project, OrgContext | None]:
    """Publishing puts work in front of everyone, so changing a site needs edit access and,
    in an organisation, a member's role: a guest with edit access does not suffice."""
    project, ctx = await authorize_project(
        session, user_id, project_id, "edit" if change else "view"
    )
    if change and ctx is not None:
        require_role(ctx, "creator")
    return project, ctx


async def authorize_messages(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID
) -> tuple[Project, OrgContext | None]:
    """What visitors sent is personal data: read by whoever may publish the project, so never
    by a guest or by someone who may only look."""
    return await authorize_publishing(session, user_id, project_id, change=True)


async def authorize_published(session: AsyncSession, name: str) -> Publication:
    """How a visitor, who has no account, is authorised: by the address alone. Unknown,
    unpublished, taken down and deleted all answer the same 404."""
    site = await publication_repo.on_show(session, name)
    if site is None:
        raise not_found("Page not found")
    if site.org_id is not None:
        await org_repo.enter_site(session, site.org_id)
    return site


# Share links: how people without an account are authorised.

PASSCODE_ATTEMPTS = 5
PASSCODE_LOCKOUT = timedelta(minutes=15)


@dataclass(frozen=True)
class ShareContext:
    link: ShareLink
    org: Organisation
    target: Review | Delivery

    @property
    def review(self) -> Review:
        if not isinstance(self.target, Review):
            raise not_found("Link not found")
        return self.target

    @property
    def delivery(self) -> Delivery:
        if not isinstance(self.target, Delivery):
            raise not_found("Link not found")
        return self.target


async def _check_passcode(session: AsyncSession, link: ShareLink, passcode: str | None) -> None:
    now = datetime.now(UTC)
    if link.locked_until and link.locked_until > now:
        wait = int((link.locked_until - now).total_seconds()) + 1
        raise AppError(
            429,
            "passcode_locked",
            "Too many wrong passcodes; try again later",
            {"retry_after": wait},
            headers={"Retry-After": str(wait)},
        )
    if not passcode:
        raise AppError(401, "passcode_required", "This link needs a passcode")
    ok, _ = security.verify_password(link.passcode_hash, passcode)
    if ok:
        link.failed_attempts, link.locked_until = 0, None
        return
    link.failed_attempts += 1
    if link.failed_attempts >= PASSCODE_ATTEMPTS:
        link.failed_attempts, link.locked_until = 0, now + PASSCODE_LOCKOUT
    await session.commit()  # the failure counts even though the request is refused
    raise AppError(401, "wrong_passcode", "That passcode is not correct")


async def open_link(
    session: AsyncSession, link: ShareLink
) -> tuple[Organisation, Review | Delivery]:
    """What the link leads to, if it still works. Says nothing about a passcode."""
    missing = not_found("Link not found")
    if link.revoked_at is not None or link.expires_at <= datetime.now(UTC):
        raise missing
    org = await org_repo.get_org(session, link.org_id)
    target = await review_repo.link_target(session, link) if org else None
    if org is None or target is None:
        raise missing
    if isinstance(target, Review):
        project = await review_repo.project(session, target.project_id)
        if project is None or project.deleted_at is not None:
            raise missing  # deleting the project withdraws what was shared from it
    return org, target


async def authorize_share(
    session: AsyncSession, token: str, passcode: str | None, permission: str = "view"
) -> ShareContext:
    """Unknown, expired and revoked all answer the same 404. Drops to the tenant's RLS role."""
    digest = security.hash_token(token)
    link = await review_repo.link_by_hash(session, digest)
    if link is not None and link.passcode_hash:
        link = await review_repo.link_by_hash(session, digest, for_update=True)
    if link is None:
        raise not_found("Link not found")
    org, target = await open_link(session, link)
    if link.passcode_hash:
        await _check_passcode(session, link, passcode)
    if permission not in link.permissions:
        raise forbidden("This link does not allow that")
    link.last_used_at = datetime.now(UTC)
    await session.flush()
    await set_tenant(session, link.org_id)
    return ShareContext(link, org, target)

"""Invitations: 256-bit single-use tokens, stored hashed, bound to one email address."""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import Settings
from app.core.errors import AppError
from app.email.jobs import app_link, queue_email
from app.models import Invitation, Membership, User, Workspace, WorkspaceGrant
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import workspaces as workspace_repo
from app.services import access, entitlements, security_events
from app.services.access import ROLE_RANK
from app.services.activity_service import notify, record_activity


@dataclass(frozen=True)
class Created:
    invitation: Invitation
    email_queued: bool
    token: str | None  # returned only when no real email will be sent


def status_of(invitation: Invitation) -> str:
    if invitation.accepted_at:
        return "accepted"
    if invitation.revoked_at:
        return "revoked"
    if invitation.expires_at <= datetime.now(UTC):
        return "expired"
    return "pending"


def _unavailable() -> AppError:
    return AppError(410, "invitation_unavailable", "This invitation can no longer be used")


async def create_invitation(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    email: str,
    role: str,
    workspace_ids: list[uuid.UUID],
    workspace_level: str,
) -> Created:
    ctx = await access.authorize_org(session, user_id, org_id, "manager")
    if ROLE_RANK[role] > ctx.rank:
        raise access.forbidden("You cannot invite someone with a role above your own")
    email = email.lower()
    for workspace_id in set(workspace_ids):
        await access.authorize_workspace(session, ctx, workspace_id, "edit")
    if await org_repo.is_member_email(session, org_id, email):
        raise AppError(409, "already_member", "This person is already a member")
    now = datetime.now(UTC)
    for older in await org_repo.pending_invitations(session, org_id, email):
        older.revoked_at = now  # one live token per address
    if role != "guest":
        await entitlements.require_room(session, org_id, "members", pending=True)
    token = security.new_url_token()
    invitation = await repo.add(
        session,
        Invitation(
            org_id=org_id,
            email=email,
            role=role,
            token_hash=security.hash_token(token),
            workspace_ids=list(set(workspace_ids)),
            workspace_level=workspace_level,
            expires_at=now + timedelta(days=settings.invitation_ttl_days),
            invited_by=user_id,
        ),
    )
    await record_activity(
        session,
        org_id=org_id,
        actor_id=user_id,
        verb="invitation.created",
        object_type="invitation",
        object_id=invitation.id,
        meta={"role": role},
    )
    link = app_link(settings, "invite", token)
    queued = await queue_email(
        session,
        settings,
        email,
        f"You are invited to {ctx.org.name} on Rune",
        f"Accept the invitation (expires in {settings.invitation_ttl_days} days):\n\n{link}\n",
    )
    real = settings.email_configured
    return Created(invitation, queued and real, None if real else token)


async def list_invitations(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[Invitation]:
    await access.authorize_org(session, user_id, org_id, "manager")
    return await repo.list_in_org(session, Invitation, org_id)


async def revoke_invitation(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, invitation_id: uuid.UUID
) -> None:
    ctx = await access.authorize_org(session, user_id, org_id, "manager")
    invitation = await repo.get_in_org(session, Invitation, org_id, invitation_id, for_update=True)
    if invitation is None:
        raise access.not_found("Invitation not found")
    if ROLE_RANK[invitation.role] > ctx.rank:
        raise access.forbidden()
    if invitation.accepted_at is None and invitation.revoked_at is None:
        await repo.update(session, invitation, {"revoked_at": datetime.now(UTC)})
        await security_events.record(
            session, org_id, user_id, "invitation.revoked", "invitation", invitation.id
        )


async def _by_token(session: AsyncSession, token: str, *, lock: bool) -> Invitation:
    invitation = await org_repo.invitation_by_hash(
        session, security.hash_token(token), for_update=lock
    )
    if invitation is None:
        raise access.not_found("Invitation not found")
    return invitation


async def invites(session: AsyncSession, token: str, email: str) -> bool:
    """Does this token invite this address, now?"""
    invitation = await org_repo.invitation_by_hash(session, security.hash_token(token))
    return (
        invitation is not None
        and invitation.email == email.lower()
        and status_of(invitation) == "pending"
        and await org_repo.get_org(session, invitation.org_id) is not None
    )


async def preview(session: AsyncSession, token: str) -> tuple[Invitation, str]:
    """Anonymous: the token is the proof. Returns (invitation, organisation name)."""
    invitation = await _by_token(session, token, lock=False)
    org = await org_repo.get_org(session, invitation.org_id)
    if org is None or status_of(invitation) != "pending":
        raise _unavailable()
    return invitation, org.name


async def accept(session: AsyncSession, user: User, token: str) -> tuple[uuid.UUID, str]:
    """Returns (org_id, role). The account email must be the invited one."""
    invitation = await _by_token(session, token, lock=True)
    if status_of(invitation) != "pending":
        raise _unavailable()
    if invitation.email != user.email:
        raise AppError(
            403, "invitation_email_mismatch", "This invitation was sent to another address"
        )
    return invitation.org_id, await redeem(session, invitation, user.id)


async def redeem(session: AsyncSession, invitation: Invitation, user_id: uuid.UUID) -> str:
    """Turn a pending invitation into a membership; also how single sign-on uses one. The
    caller has established that the account is the invited person. Returns the role."""
    if status_of(invitation) != "pending":
        raise _unavailable()
    org = await org_repo.get_org(session, invitation.org_id, for_update=True)
    if org is None:
        raise _unavailable()
    # The inviter must still be able to grant this role.
    inviter = await org_repo.get_membership(session, org.id, invitation.invited_by)
    if (
        inviter is None
        or inviter.status != "active"
        or ROLE_RANK[inviter.role] < max(ROLE_RANK[invitation.role], ROLE_RANK["manager"])
    ):
        raise _unavailable()
    if await org_repo.get_membership(session, org.id, user_id) is not None:
        raise AppError(409, "already_member", "You are already a member")
    role = invitation.role
    await access.set_tenant(session, org.id)
    if role != "guest":
        await entitlements.require_room(session, org.id, "members")
    await repo.add(session, Membership(org_id=org.id, user_id=user_id, role=role))
    for workspace_id in invitation.workspace_ids:
        workspace = await repo.get_in_org(session, Workspace, org.id, workspace_id)
        if workspace and not await workspace_repo.get_grant(session, org.id, workspace_id, user_id):
            await repo.add(
                session,
                WorkspaceGrant(
                    org_id=org.id,
                    workspace_id=workspace_id,
                    user_id=user_id,
                    level=invitation.workspace_level,
                ),
            )
    await repo.update(session, invitation, {"accepted_at": datetime.now(UTC)})
    await record_activity(
        session,
        org_id=org.id,
        actor_id=user_id,
        verb="member.joined",
        object_type="user",
        object_id=user_id,
        meta={"role": role},
    )
    await notify(
        session,
        user_ids=[invitation.invited_by],
        org_id=org.id,
        kind="invitation.accepted",
        title=f"Your invitation to {org.name} was accepted",
    )
    return role

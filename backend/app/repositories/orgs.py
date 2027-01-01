import uuid
from typing import Any

from sqlalchemy import delete, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Invitation,
    JobPerson,
    Membership,
    Organisation,
    Task,
    Team,
    TeamMember,
    User,
    WorkspaceGrant,
)


async def set_tenant(session: AsyncSession, org_id: uuid.UUID) -> None:
    """Drop to the RLS-restricted role for the rest of this transaction (ADR-0016 item 6)."""
    await session.execute(text("SET LOCAL ROLE rune_app"))
    await session.execute(text("SELECT set_config('app.org_id', :org, true)"), {"org": str(org_id)})


async def enter_site(session: AsyncSession, org_id: uuid.UUID) -> None:
    """The same for a visitor of a published site, where the login may become rune_app. The
    publishing server's own role may not, on purpose: it has fewer rights than that."""
    await session.execute(
        text(
            "SELECT set_config('app.org_id', :org, true), "
            "CASE WHEN pg_has_role('rune_app', 'MEMBER') "
            "THEN set_config('role', 'rune_app', true) END"
        ),
        {"org": str(org_id)},
    )


async def leave_tenant(session: AsyncSession) -> None:
    """Back to the application's own role, for account tables no tenant may read."""
    await session.execute(text("SET LOCAL ROLE NONE"))


async def get_org(
    session: AsyncSession, org_id: uuid.UUID, *, for_update: bool = False
) -> Organisation | None:
    stmt = select(Organisation).where(Organisation.id == org_id, Organisation.deleted_at.is_(None))
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return await session.scalar(stmt)


async def slug_exists(session: AsyncSession, slug: str) -> bool:
    return bool(await session.scalar(select(Organisation.id).where(Organisation.slug == slug)))


async def get_membership(
    session: AsyncSession, org_id: uuid.UUID, user_id: uuid.UUID
) -> Membership | None:
    return await session.scalar(
        select(Membership)
        .where(Membership.org_id == org_id, Membership.user_id == user_id)
        .execution_options(populate_existing=True)
    )


async def list_orgs_for(
    session: AsyncSession, user_id: uuid.UUID
) -> list[tuple[Organisation, str]]:
    stmt = (
        select(Organisation, Membership.role)
        .join(Membership, Membership.org_id == Organisation.id)
        .where(
            Membership.user_id == user_id,
            Membership.status == "active",
            Organisation.deleted_at.is_(None),
        )
        .order_by(Organisation.name, Organisation.id)
    )
    return [(o, r) for o, r in (await session.execute(stmt)).all()]


async def list_members(
    session: AsyncSession, org_id: uuid.UUID, user_ids: list[uuid.UUID] | None = None
) -> list[Any]:
    # Explicit columns: rune_app has no access to password hashes.
    stmt = (
        select(
            Membership.user_id,
            Membership.role,
            Membership.status,
            Membership.created_at,
            User.email,
            User.display_name,
        )
        .join(User, User.id == Membership.user_id)
        .where(Membership.org_id == org_id)
        .order_by(Membership.created_at, Membership.id)
    )
    if user_ids is not None:
        stmt = stmt.where(Membership.user_id.in_(user_ids))
    return list((await session.execute(stmt)).all())


async def is_member_email(session: AsyncSession, org_id: uuid.UUID, email: str) -> bool:
    return bool(
        await session.scalar(
            select(Membership.id)
            .join(User, User.id == Membership.user_id)
            .where(Membership.org_id == org_id, User.email == email)
        )
    )


async def active_member_ids(session: AsyncSession, org_id: uuid.UUID) -> set[uuid.UUID]:
    stmt = select(Membership.user_id).where(
        Membership.org_id == org_id, Membership.status == "active"
    )
    return set((await session.scalars(stmt)).all())


async def administrators(session: AsyncSession, org_id: uuid.UUID) -> list[uuid.UUID]:
    stmt = select(Membership.user_id).where(
        Membership.org_id == org_id,
        Membership.status == "active",
        Membership.role.in_(("owner", "admin")),
    )
    return list((await session.scalars(stmt)).all())


async def count_active_owners(session: AsyncSession, org_id: uuid.UUID) -> int:
    return await session.scalar(
        select(func.count())
        .select_from(Membership)
        .where(
            Membership.org_id == org_id,
            Membership.role == "owner",
            Membership.status == "active",
        )
    )


async def remove_person(session: AsyncSession, org_id: uuid.UUID, user_id: uuid.UUID) -> None:
    await session.execute(
        update(Task)
        .where(Task.org_id == org_id, Task.assignee_id == user_id)
        .values(assignee_id=None)
    )
    for model in (JobPerson, WorkspaceGrant, TeamMember, Membership):
        await session.execute(delete(model).where(model.org_id == org_id, model.user_id == user_id))


async def invitation_by_hash(
    session: AsyncSession, token_hash: str, *, for_update: bool = False
) -> Invitation | None:
    stmt = select(Invitation).where(Invitation.token_hash == token_hash)
    if for_update:
        stmt = stmt.with_for_update()
    return await session.scalar(stmt)


async def pending_invitations(
    session: AsyncSession, org_id: uuid.UUID, email: str
) -> list[Invitation]:
    stmt = select(Invitation).where(
        Invitation.org_id == org_id,
        Invitation.email == email,
        Invitation.accepted_at.is_(None),
        Invitation.revoked_at.is_(None),
    )
    return list((await session.scalars(stmt)).all())


async def team_by_name(session: AsyncSession, org_id: uuid.UUID, name: str) -> Team | None:
    return await session.scalar(select(Team).where(Team.org_id == org_id, Team.name == name))


async def get_team_member(
    session: AsyncSession, org_id: uuid.UUID, team_id: uuid.UUID, user_id: uuid.UUID
) -> TeamMember | None:
    return await session.scalar(
        select(TeamMember).where(
            TeamMember.org_id == org_id,
            TeamMember.team_id == team_id,
            TeamMember.user_id == user_id,
        )
    )

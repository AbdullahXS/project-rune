import uuid
from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Blob,
    EmailToken,
    Invitation,
    JobPerson,
    Membership,
    Notification,
    NotificationPreference,
    Organisation,
    Project,
    PushDevice,
    RecoveryCode,
    SignIn,
    Task,
    TeamMember,
    UserMfa,
    WorkspaceGrant,
)


async def get_mfa(
    session: AsyncSession, user_id: uuid.UUID, *, for_update: bool = False
) -> UserMfa | None:
    stmt = select(UserMfa).where(UserMfa.user_id == user_id)
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return await session.scalar(stmt)


async def delete_mfa(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user_id))
    await session.execute(delete(UserMfa).where(UserMfa.user_id == user_id))


async def delete_recovery_codes(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user_id))


async def unused_recovery_code(
    session: AsyncSession, user_id: uuid.UUID, code_hash: str
) -> RecoveryCode | None:
    return await session.scalar(
        select(RecoveryCode).where(
            RecoveryCode.user_id == user_id,
            RecoveryCode.code_hash == code_hash,
            RecoveryCode.used_at.is_(None),
        )
    )


async def recovery_codes_left(session: AsyncSession, user_id: uuid.UUID) -> int:
    return await session.scalar(
        select(func.count())
        .select_from(RecoveryCode)
        .where(RecoveryCode.user_id == user_id, RecoveryCode.used_at.is_(None))
    )


async def email_token_for_update(
    session: AsyncSession, kind: str, token_hash: str
) -> EmailToken | None:
    return await session.scalar(
        select(EmailToken)
        .where(EmailToken.kind == kind, EmailToken.token_hash == token_hash)
        .with_for_update()
    )


async def spend_email_tokens(
    session: AsyncSession, user_id: uuid.UUID, kind: str, now: datetime
) -> None:
    await session.execute(
        update(EmailToken)
        .where(EmailToken.user_id == user_id, EmailToken.kind == kind, EmailToken.used_at.is_(None))
        .values(used_at=now)
    )


async def memberships_of(session: AsyncSession, user_id: uuid.UUID) -> list[tuple]:
    """(membership, organisation) for every live organisation, ordered for stable locking."""
    stmt = (
        select(Membership, Organisation)
        .join(Organisation, Organisation.id == Membership.org_id)
        .where(Membership.user_id == user_id, Organisation.deleted_at.is_(None))
        .order_by(Organisation.id)
    )
    return list((await session.execute(stmt)).all())


async def personal_projects(session: AsyncSession, user_id: uuid.UUID) -> list[Project]:
    stmt = (
        select(Project)
        .where(Project.owner_id == user_id, Project.org_id.is_(None), Project.deleted_at.is_(None))
        .order_by(Project.created_at)
    )
    return list((await session.scalars(stmt)).all())


async def personal_blobs(session: AsyncSession, user_id: uuid.UUID) -> list[Blob]:
    return list((await session.scalars(select(Blob).where(Blob.user_id == user_id))).all())


async def notifications_of(session: AsyncSession, user_id: uuid.UUID) -> list[Notification]:
    stmt = select(Notification).where(Notification.user_id == user_id)
    return list((await session.scalars(stmt.order_by(Notification.created_at))).all())


async def erase_personal_data(session: AsyncSession, user_id: uuid.UUID, email: str) -> None:
    await session.execute(update(Task).where(Task.assignee_id == user_id).values(assignee_id=None))
    for model in (
        WorkspaceGrant,
        TeamMember,
        Membership,
        Notification,
        EmailToken,
        JobPerson,
        NotificationPreference,
        PushDevice,
        SignIn,
    ):
        await session.execute(delete(model).where(model.user_id == user_id))
    await delete_mfa(session, user_id)
    await session.execute(delete(Invitation).where(Invitation.email == email))
    # Personal projects (with snapshots and asset links) and personal files.
    await session.execute(
        delete(Project).where(Project.owner_id == user_id, Project.org_id.is_(None))
    )
    await session.execute(delete(Blob).where(Blob.user_id == user_id))

"""Account security: sessions, passwords, email verification, export and erasure."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import Settings
from app.core.crypto import encrypt
from app.core.errors import AppError
from app.models import User
from app.repositories import account as account_repo
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import platform as platform_repo
from app.repositories import security as security_repo
from app.repositories import tokens as token_repo
from app.services import account_jobs, link_service, queue, sign_in_waits
from app.storage import Storage


def _bad_token() -> AppError:
    return AppError(400, "invalid_token", "This link is invalid or has expired")


def confirm_password(user: User, password: str) -> None:
    ok, _ = security.verify_password(user.password_hash, password)
    if not ok:
        raise AppError(403, "wrong_password", "The password is incorrect")


async def _spend(session: AsyncSession, kind: str, token: str) -> User:
    now = datetime.now(UTC)
    row = await account_repo.email_token_for_update(session, kind, security.hash_token(token))
    if row is None or row.used_at is not None or row.expires_at <= now:
        raise _bad_token()
    user = await session.get(User, row.user_id)
    if user is None or user.deleted_at is not None:
        raise _bad_token()
    await account_repo.spend_email_tokens(session, user.id, kind, now)
    return user


async def verify_email(session: AsyncSession, token: str) -> None:
    user = await _spend(session, "verify", token)
    if user.email_verified_at is None:
        user.email_verified_at = datetime.now(UTC)


async def request_password_reset(session: AsyncSession, settings: Settings, email: str) -> None:
    """Does the same work whether or not the account exists: the worker looks it up later."""
    if not settings.can_send_email:
        raise AppError(503, "email_not_configured", "This server cannot send email")
    await queue.enqueue(
        session,
        account_jobs.PASSWORD_RESET,
        {"email": encrypt(settings, "mail", email.lower())},
    )


async def reset_password(
    session: AsyncSession, token: str, new_password: str, user_agent: str | None = None
) -> None:
    """Revokes every session. MFA stays in place."""
    user = await _spend(session, "reset", token)
    user.password_hash = security.hash_password(new_password)
    if user.email_verified_at is None:
        user.email_verified_at = datetime.now(UTC)  # the link proved the inbox
    await token_repo.revoke_user(session, user.id, datetime.now(UTC))
    await platform_repo.unlink_sso(session, user.id)  # the inbox owner takes the account back
    await sign_in_waits.owner_is_here(session, user, user_agent)


async def change_password(
    session: AsyncSession,
    user: User,
    current: str,
    new: str,
    keep_session: uuid.UUID | None,
) -> None:
    confirm_password(user, current)
    user.password_hash = security.hash_password(new)
    now = datetime.now(UTC)
    await account_repo.spend_email_tokens(session, user.id, "reset", now)
    await token_repo.revoke_user(session, user.id, now, keep=keep_session)


async def list_sessions(session: AsyncSession, user_id: uuid.UUID) -> list[Any]:
    return await token_repo.list_sessions(session, user_id, datetime.now(UTC))


async def revoke_session(session: AsyncSession, user_id: uuid.UUID, session_id: uuid.UUID) -> None:
    now = datetime.now(UTC)
    if not await token_repo.live_token(session, user_id, session_id, now):
        raise AppError(404, "not_found", "Session not found")
    await token_repo.revoke_family(session, session_id, now)


async def revoke_other_sessions(
    session: AsyncSession, user_id: uuid.UUID, keep: uuid.UUID | None
) -> None:
    await token_repo.revoke_user(session, user_id, datetime.now(UTC), keep=keep)


async def export_account(session: AsyncSession, user: User) -> dict[str, Any]:
    """The user's own data. Organisation content belongs to the organisation."""
    return {
        "exported_at": datetime.now(UTC),
        "profile": {
            "id": user.id,
            "email": user.email,
            "display_name": user.display_name,
            "created_at": user.created_at,
            "email_verified_at": user.email_verified_at,
        },
        "organisations": [
            {"id": org.id, "name": org.name, "role": m.role, "joined_at": m.created_at}
            for m, org in await account_repo.memberships_of(session, user.id)
        ],
        "projects": [
            {
                "id": p.id,
                "name": p.name,
                "kind": p.kind,
                "folder": p.folder,
                "created_at": p.created_at,
                "document": p.document,
            }
            for p in await account_repo.personal_projects(session, user.id)
        ],
        "files": [
            {"sha256": b.sha256, "mime": b.mime, "bytes": b.bytes}
            for b in await account_repo.personal_blobs(session, user.id)
        ],
        "sessions": [
            {"user_agent": s.user_agent, "created_at": s.created_at}
            for s in await list_sessions(session, user.id)
        ],
        "sign_ins": [
            {
                "ok": s.ok,
                "method": s.method,
                "user_agent": s.user_agent,
                "network": s.network,
                "created_at": s.created_at,
            }
            for s in await security_repo.sign_ins(session, user.id, 1000)
        ],
        "notifications": [
            {"title": n.title, "body": n.body, "created_at": n.created_at}
            for n in await account_repo.notifications_of(session, user.id)
        ],
    }


async def delete_account(
    session: AsyncSession, storage: Storage, user: User, password: str
) -> None:
    """Erases personal data and anonymises the row, which organisation content still points to."""
    confirm_password(user, password)
    blocking = []
    for membership, org in await account_repo.memberships_of(session, user.id):
        if membership.role != "owner" or membership.status != "active":
            continue
        await org_repo.get_org(session, org.id, for_update=True)
        if await org_repo.count_active_owners(session, org.id) <= 1:
            blocking.append({"id": str(org.id), "name": org.name})
    if blocking:
        raise AppError(
            409,
            "sole_owner",
            "Transfer ownership or delete these organisations first",
            {"organisations": blocking},
        )
    keys = [
        key
        for blob in await account_repo.personal_blobs(session, user.id)
        for key in (blob.storage_key, blob.thumb_key)
        if key
    ]
    left_open = [
        (org.id, count)
        for _, org in await account_repo.memberships_of(session, user.id)
        if (count := await link_service.count_open(session, org.id, user.id))
    ]
    await account_repo.erase_personal_data(session, user.id, user.email)
    await token_repo.delete_for_user(session, user.id)
    await repo.update(
        session,
        user,
        {
            "email": f"deleted-{user.id}@deleted.invalid",
            "password_hash": "!",
            "display_name": "Deleted user",
            "email_verified_at": None,
            "deleted_at": datetime.now(UTC),
        },
    )
    for org_id, count in left_open:
        await link_service.tell_managers(session, org_id, user.id, "a deleted account", count)
    await session.commit()  # only remove bytes once the rows are really gone
    for key in keys:
        await storage.delete(key)


async def update_profile(session: AsyncSession, user: User, display_name: str) -> User:
    return await repo.update(session, user, {"display_name": display_name})

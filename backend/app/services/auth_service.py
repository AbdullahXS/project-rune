"""Authentication logic (ADR-0008). Routes stay thin; all token/credential rules live here."""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import Settings
from app.core.errors import AppError
from app.models import User
from app.repositories import tokens as token_repo
from app.repositories import users as user_repo


@dataclass(frozen=True)
class IssuedTokens:
    user: User
    access_token: str
    refresh_token: str


def _invalid_credentials() -> AppError:
    return AppError(401, "invalid_credentials", "Invalid email or password")


def _invalid_refresh() -> AppError:
    return AppError(401, "invalid_refresh_token", "Refresh token is invalid or expired")


async def _issue(
    session: AsyncSession,
    settings: Settings,
    user: User,
    family_id: uuid.UUID,
    user_agent: str | None,
) -> IssuedTokens:
    raw = security.new_refresh_token()
    now = datetime.now(UTC)
    await token_repo.add(
        session,
        user_id=user.id,
        token_hash=security.hash_refresh_token(raw),
        family_id=family_id,
        expires_at=now + timedelta(seconds=settings.refresh_ttl_seconds),
        user_agent=user_agent,
    )
    access = security.create_access_token(user.id, settings.jwt_secret, settings.access_ttl_seconds)
    return IssuedTokens(user, access, raw)


async def register(
    session: AsyncSession,
    settings: Settings,
    email: str,
    password: str,
    display_name: str,
    user_agent: str | None,
) -> IssuedTokens:
    if await user_repo.get_by_email(session, email):
        raise AppError(409, "email_taken", "An account with this email already exists")
    try:
        user = await user_repo.create(
            session, email, security.hash_password(password), display_name.strip()
        )
    except IntegrityError as exc:  # concurrent registration race
        await session.rollback()
        raise AppError(409, "email_taken", "An account with this email already exists") from exc
    return await _issue(session, settings, user, uuid.uuid4(), user_agent)


async def login(
    session: AsyncSession,
    settings: Settings,
    email: str,
    password: str,
    user_agent: str | None,
) -> IssuedTokens:
    user = await user_repo.get_by_email(session, email)
    # verify_password always performs one argon2 verification (dummy hash if no user).
    ok, new_hash = security.verify_password(user.password_hash if user else None, password)
    if not ok or user is None:
        raise _invalid_credentials()
    if new_hash:
        user.password_hash = new_hash
    return await _issue(session, settings, user, uuid.uuid4(), user_agent)


async def refresh(
    session: AsyncSession, settings: Settings, raw_token: str, user_agent: str | None
) -> IssuedTokens:
    row = await token_repo.get_by_hash_for_update(session, security.hash_refresh_token(raw_token))
    if row is None:
        raise _invalid_refresh()
    now = datetime.now(UTC)
    if row.revoked_at is not None:
        # An already-rotated (or logged-out) token was replayed: assume theft, kill the family.
        await token_repo.revoke_family(session, row.family_id, now)
        await session.commit()  # persist the revocation even though we raise
        raise _invalid_refresh()
    if row.expires_at <= now:
        raise _invalid_refresh()
    user = await user_repo.get_by_id(session, row.user_id)
    if user is None:
        raise _invalid_refresh()
    issued = await _issue(session, settings, user, row.family_id, user_agent)
    new_row = await token_repo.get_by_hash_for_update(
        session, security.hash_refresh_token(issued.refresh_token)
    )
    row.revoked_at = now
    row.replaced_by = new_row.id if new_row else None
    return issued


async def logout(session: AsyncSession, raw_token: str | None) -> None:
    """Idempotent: unknown/expired tokens are ignored."""
    if not raw_token:
        return
    row = await token_repo.get_by_hash_for_update(session, security.hash_refresh_token(raw_token))
    if row is not None:
        await token_repo.revoke_family(session, row.family_id, datetime.now(UTC))

"""TOTP second factor with single-use recovery codes, replay protection and lockout."""

import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security, totp
from app.core.config import Settings
from app.core.crypto import decrypt, encrypt
from app.core.errors import AppError
from app.models import RecoveryCode, User, UserMfa
from app.repositories import account as account_repo
from app.repositories import base as repo
from app.services import auth_service, security_events
from app.services.account_service import confirm_password
from app.services.auth_service import IssuedTokens
from app.services.security_events import security_event

MAX_FAILURES = 5
LOCKOUT = timedelta(minutes=5)
RECOVERY_CODES = 10
_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"


def _normalise(code: str) -> str:
    return code.replace("-", "").replace(" ", "").lower()


async def _enabled(session: AsyncSession, user_id: uuid.UUID) -> UserMfa:
    row = await account_repo.get_mfa(session, user_id, for_update=True)
    if row is None or row.enabled_at is None:
        raise AppError(409, "mfa_not_enabled", "Two-factor authentication is not enabled")
    return row


async def _check(session: AsyncSession, settings: Settings, row: UserMfa, code: str) -> None:
    """`row` must be locked. A wrong code is recorded even though the request fails."""
    now = datetime.now(UTC)
    if row.locked_until and row.locked_until > now:
        wait = int((row.locked_until - now).total_seconds()) + 1
        raise AppError(
            429,
            "mfa_locked",
            "Too many wrong codes; try again later",
            {"retry_after": wait},
            headers={"Retry-After": str(wait)},
        )
    code = _normalise(code)
    secret = decrypt(settings, "totp", row.secret_encrypted)
    step = totp.verify(secret, code, time.time(), row.last_step)
    if step is not None:
        row.last_step = step
    else:
        recovery = None
        if row.enabled_at is not None:
            recovery = await account_repo.unused_recovery_code(
                session, row.user_id, security.hash_token(code)
            )
        if recovery is None:
            row.failed_count += 1
            if row.failed_count >= MAX_FAILURES:
                row.failed_count, row.locked_until = 0, now + LOCKOUT
            await session.commit()
            raise AppError(401, "invalid_code", "That code is not valid")
        recovery.used_at = now
    row.failed_count, row.locked_until = 0, None
    await session.flush()


async def _new_recovery_codes(session: AsyncSession, user_id: uuid.UUID) -> list[str]:
    await account_repo.delete_recovery_codes(session, user_id)
    codes = []
    for _ in range(RECOVERY_CODES):
        raw = "".join(secrets.choice(_ALPHABET) for _ in range(16))
        session.add(RecoveryCode(user_id=user_id, code_hash=security.hash_token(raw)))
        codes.append("-".join(raw[i : i + 4] for i in range(0, 16, 4)))
    await session.flush()
    return codes


async def status(session: AsyncSession, user_id: uuid.UUID) -> tuple[bool, int]:
    row = await account_repo.get_mfa(session, user_id)
    enabled = bool(row and row.enabled_at)
    left = await account_repo.recovery_codes_left(session, user_id) if enabled else 0
    return enabled, left


async def setup(
    session: AsyncSession, settings: Settings, user: User, password: str
) -> tuple[str, str]:
    confirm_password(user, password)
    row = await account_repo.get_mfa(session, user.id, for_update=True)
    if row is not None and row.enabled_at is not None:
        raise AppError(409, "mfa_already_enabled", "Two-factor authentication is already on")
    secret = totp.new_secret()
    sealed = encrypt(settings, "totp", secret)
    if row is None:
        await repo.add(session, UserMfa(user_id=user.id, secret_encrypted=sealed))
    else:
        row.secret_encrypted = sealed
    return secret, totp.otpauth_uri(secret, user.email)


async def enable(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, code: str
) -> list[str]:
    row = await account_repo.get_mfa(session, user_id, for_update=True)
    if row is None or row.enabled_at is not None:
        raise AppError(409, "mfa_setup_required", "Start the setup first")
    await _check(session, settings, row, code)
    row.enabled_at = datetime.now(UTC)
    security_event("mfa_enabled", user_id=row.user_id)
    return await _new_recovery_codes(session, user_id)


async def disable(
    session: AsyncSession, settings: Settings, user: User, password: str, code: str
) -> None:
    confirm_password(user, password)
    await _check(session, settings, await _enabled(session, user.id), code)
    await account_repo.delete_mfa(session, user.id)
    security_event("mfa_disabled", user_id=user.id)


async def regenerate_codes(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, code: str
) -> list[str]:
    await _check(session, settings, await _enabled(session, user_id), code)
    return await _new_recovery_codes(session, user_id)


async def complete_login(
    session: AsyncSession,
    settings: Settings,
    mfa_token: str,
    code: str,
    user_agent: str | None,
) -> IssuedTokens:
    expired = AppError(401, "invalid_token", "Sign in again")
    try:
        claims = security.decode_mfa_challenge(mfa_token, settings.jwt_secret)
    except security.TokenError as exc:
        raise expired from exc
    user = await session.get(User, uuid.UUID(claims["sub"]))
    if (
        user is None
        or user.deleted_at is not None
        or claims["pv"] != auth_service.password_fingerprint(user)
    ):
        raise expired
    try:
        await _check(session, settings, await _enabled(session, user.id), code)
    except AppError as exc:
        if exc.code == "invalid_code":
            await security_events.sign_in_failed(session, user.id, "code", user_agent)
        raise
    return await auth_service.start_session(session, settings, user, user_agent, method="code")

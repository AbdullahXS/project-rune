"""Authentication logic (ADR-0008). Routes stay thin; all token/credential rules live here."""

import hmac
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import Settings
from app.core.errors import AppError
from app.email.jobs import app_link, queue_email
from app.models import EmailToken, RefreshToken, User
from app.repositories import account as account_repo
from app.repositories import base as repo
from app.repositories import security as security_repo
from app.repositories import tokens as token_repo
from app.repositories import users as user_repo
from app.services import invitation_service, security_events, sign_in_waits
from app.services.security_events import security_event


@dataclass(frozen=True)
class IssuedTokens:
    user: User
    access_token: str
    refresh_token: str
    token_id: uuid.UUID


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
    sso_org_id: uuid.UUID | None = None,
    replaces: str | None = None,
) -> IssuedTokens:
    token_id = uuid.uuid4()
    raw = (
        security.next_refresh_token(replaces, token_id, settings.jwt_secret)
        if replaces
        else security.new_refresh_token()
    )
    now = datetime.now(UTC)
    await token_repo.add(
        session,
        user_id=user.id,
        token_hash=security.hash_refresh_token(raw),
        family_id=family_id,
        expires_at=now + timedelta(seconds=settings.refresh_ttl_seconds),
        user_agent=user_agent,
        sso_org_id=sso_org_id,
        token_id=token_id,
    )
    return _with_access(settings, user, family_id, raw, token_id)


def _with_access(
    settings: Settings, user: User, family_id: uuid.UUID, raw: str, token_id: uuid.UUID
) -> IssuedTokens:
    access = security.create_access_token(
        user.id, settings.jwt_secret, settings.access_ttl_seconds, sid=family_id
    )
    return IssuedTokens(user, access, raw, token_id)


async def _may_sign_up(
    session: AsyncSession, settings: Settings, email: str, invitation: str | None
) -> bool:
    """Raises if not; returns whether the address has to be confirmed before the first session."""
    if settings.sign_ups == "open" or not await security_repo.anybody(session):
        return False  # somebody has to be the first on a new server
    if invitation and await invitation_service.invites(session, invitation, email):
        return False
    if settings.sign_ups == "domains":
        if email.lower().rpartition("@")[2] in settings.sign_up_domain_set:
            return True
        raise AppError(403, "sign_up_domain", "Accounts here need an address of the organisation")
    raise AppError(403, "sign_up_invited", "You need an invitation to make an account here")


def _unconfirmed() -> AppError:
    return AppError(
        403, "email_unconfirmed", "Confirm your email address first; we sent you a message"
    )


async def register(
    session: AsyncSession,
    settings: Settings,
    email: str,
    password: str,
    display_name: str,
    user_agent: str | None,
    invitation: str | None = None,
) -> IssuedTokens:
    if settings.owner_password is not None and not hmac.compare_digest(
        password.encode(), settings.owner_password.encode()
    ):
        raise AppError(403, "registration_closed", "This workspace has one owner")
    confirm = await _may_sign_up(session, settings, email, invitation)
    if await user_repo.get_by_email(session, email):
        raise AppError(409, "email_taken", "An account with this email already exists")
    try:
        user = await user_repo.create(
            session, email, security.hash_password(password), display_name.strip()
        )
    except IntegrityError as exc:  # concurrent registration race
        await session.rollback()
        raise AppError(409, "email_taken", "An account with this email already exists") from exc
    user.confirm_required = confirm
    await send_verification(session, settings, user)
    if confirm:
        await session.commit()  # the account is made; it opens once the address is confirmed
        raise _unconfirmed()
    return await start_session(session, settings, user, user_agent, method="register")


async def login(
    session: AsyncSession,
    settings: Settings,
    email: str,
    password: str,
    user_agent: str | None,
) -> IssuedTokens:
    attempt = await sign_in_waits.begin(session, settings, email)
    user = await user_repo.get_by_email(session, email)
    # verify_password always performs one argon2 verification (dummy hash if no user).
    ok, new_hash = security.verify_password(user.password_hash if user else None, password)
    if not ok or user is None:
        security_event("sign_in_failed", user_id=user.id if user else None)
        if user is not None and user.deleted_at is None:
            await security_events.sign_in_failed(session, user.id, "password", user_agent)
        else:
            await sign_in_waits.failed(session, attempt)
        raise _invalid_credentials()
    await sign_in_waits.right(session, attempt)
    if new_hash:
        user.password_hash = new_hash
    if user.confirm_required and user.email_verified_at is None:
        await send_verification(session, settings, user)
        await session.commit()
        raise _unconfirmed()
    mfa = await account_repo.get_mfa(session, user.id)
    if mfa is not None and mfa.enabled_at is not None:
        # The password alone gives nothing but a short-lived challenge.
        challenge = security.create_mfa_challenge(
            user.id, settings.jwt_secret, password_fingerprint(user)
        )
        raise AppError(
            401,
            "mfa_required",
            "Enter the code from your authenticator app",
            {"mfa_token": challenge, "expires_in": security.MFA_CHALLENGE_TTL_SECONDS},
        )
    return await start_session(session, settings, user, user_agent)


def password_fingerprint(user: User) -> str:
    return security.hash_token(user.password_hash)[:16]


async def start_session(
    session: AsyncSession,
    settings: Settings,
    user: User,
    user_agent: str | None,
    sso_org_id: uuid.UUID | None = None,
    method: str = "password",
) -> IssuedTokens:
    await security_events.signed_in(session, user.id, method, user_agent)
    return await _issue(session, settings, user, uuid.uuid4(), user_agent, sso_org_id)


async def sso_session_allowed(
    session: AsyncSession, user_id: uuid.UUID, sso_org_id: uuid.UUID
) -> bool:
    """An organisation's identity provider may only open accounts that are wholly its own."""
    memberships = await account_repo.memberships_of(session, user_id)
    return {m.org_id for m, _ in memberships if m.status == "active"} == {sso_org_id}


async def signed_in_user(
    session: AsyncSession, settings: Settings, access_token: str | None, raw_refresh: str | None
) -> uuid.UUID | None:
    """Whose live session this browser holds, if any."""
    now = datetime.now(UTC)
    if raw_refresh:
        row = await token_repo.get_by_hash_for_update(
            session, security.hash_refresh_token(raw_refresh)
        )
        if row is not None and row.revoked_at is None and row.expires_at > now:
            return row.user_id
    if access_token:
        try:
            payload = security.decode_access_token(access_token, settings.jwt_secret)
        except security.TokenError:
            return None
        user_id, sid = uuid.UUID(payload["sub"]), payload.get("sid")
        if sid and await token_repo.live_token(session, user_id, uuid.UUID(sid), now):
            return user_id
    return None


VERIFY_TTL = timedelta(hours=24)


async def send_verification(session: AsyncSession, settings: Settings, user: User) -> bool:
    """True only if a real email is on its way (or, in development, written to the outbox)."""
    if user.email_verified_at is not None or not settings.can_send_email:
        return False
    token = security.new_url_token()
    await repo.add(
        session,
        EmailToken(
            user_id=user.id,
            kind="verify",
            token_hash=security.hash_token(token),
            expires_at=datetime.now(UTC) + VERIFY_TTL,
        ),
    )
    return await queue_email(
        session,
        settings,
        user.email,
        "Confirm your email for Rune",
        f"Confirm your address (expires in 24 hours):\n\n"
        f"{app_link(settings, 'verify-email', token)}\n",
    )


# A token is accepted for this long after it was replaced: a second tab that sent it at the same
# moment, or a client whose answer was lost, gets the same successor. The session is not forked,
# and its successor lives no longer for it. Whoever holds a copy could follow the owner at each
# step this way, so it happens only so many times a day before it counts as theft (ADR-0055).
LATE_SECONDS = 10
LATE_A_DAY = 10


async def _successor(
    session: AsyncSession, settings: Settings, row: RefreshToken, raw_token: str, now: datetime
) -> tuple[uuid.UUID, str] | None:
    """What this replaced token was replaced by, where that may be said again."""
    if row.replaced_by is None or row.revoked_at is None:  # signed out, not replaced
        return None
    if now - row.revoked_at > timedelta(seconds=LATE_SECONDS):
        return None
    raw = security.next_refresh_token(raw_token, row.replaced_by, settings.jwt_secret)
    following = await token_repo.get_by_hash_for_update(session, security.hash_refresh_token(raw))
    if following is None or following.revoked_at is not None:
        return None
    day = now - timedelta(days=1)
    if await token_repo.late_uses(session, row.family_id, day) >= LATE_A_DAY:
        return None
    return following.id, raw


async def session_of(session: AsyncSession, raw_token: str) -> uuid.UUID | None:
    """Whose turn it is to be counted. Says nothing of whether the token still opens anything."""
    return await token_repo.family_of(session, security.hash_refresh_token(raw_token))


async def refresh(
    session: AsyncSession, settings: Settings, raw_token: str, user_agent: str | None
) -> IssuedTokens:
    row = await token_repo.get_by_hash_for_update(session, security.hash_refresh_token(raw_token))
    if row is None:
        raise _invalid_refresh()
    now = datetime.now(UTC)
    late = None
    if row.revoked_at is not None:
        late = await _successor(session, settings, row, raw_token, now)
    if row.revoked_at is not None and late is None:
        # An already-rotated (or logged-out) token was replayed: assume theft, kill the family.
        await token_repo.revoke_family(session, row.family_id, now)
        await session.commit()  # persist the revocation even though we raise
        raise _invalid_refresh()
    if row.expires_at <= now:
        raise _invalid_refresh()
    user = await user_repo.get_by_id(session, row.user_id)
    if user is None:
        raise _invalid_refresh()
    if row.sso_org_id and not await sso_session_allowed(session, user.id, row.sso_org_id):
        await token_repo.revoke_family(session, row.family_id, now)
        await session.commit()
        raise _invalid_refresh()
    if late is not None:
        row.late_uses += 1
        return _with_access(settings, user, row.family_id, late[1], late[0])
    issued = await _issue(
        session, settings, user, row.family_id, user_agent, row.sso_org_id, replaces=raw_token
    )
    row.revoked_at = now
    row.replaced_by = issued.token_id
    return issued


async def logout(session: AsyncSession, raw_token: str | None) -> None:
    """Idempotent: unknown/expired tokens are ignored."""
    if not raw_token:
        return
    row = await token_repo.get_by_hash_for_update(session, security.hash_refresh_token(raw_token))
    if row is not None:
        await token_repo.revoke_family(session, row.family_id, datetime.now(UTC))

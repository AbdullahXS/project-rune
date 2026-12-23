"""OpenID Connect sign-in per organisation: code flow with PKCE, state and nonce.

The organisation's provider is trusted only for that organisation:
- an existing account is never linked by email, only by its signed-in owner;
- it cannot be used by an account that also belongs to another organisation;
- accounts it creates are not marked email-verified, and a password reset unlinks it.
"""

import base64
import hashlib
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import quote, urlencode

import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import outbound, security
from app.core.config import Settings
from app.core.crypto import decrypt, encrypt
from app.core.errors import AppError
from app.models import Integration, Membership, OidcState, Organisation, SsoIdentity, User
from app.repositories import account as account_repo
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import platform as platform_repo
from app.repositories import users as user_repo
from app.services import access, auth_service, entitlements, invitation_service
from app.services.security_events import security_event

STATE_TTL = timedelta(minutes=10)
ALGORITHMS = ("RS256", "PS256", "ES256")


def _fail(code: str, message: str) -> AppError:
    return AppError(403, code, message)


async def _fetch_json(method: str, url: str, **kwargs: Any) -> dict[str, Any]:
    try:
        reply = await outbound.request(method, url, **kwargs)
        data = json.loads(reply.body)
    except Exception as exc:  # blocked, unreachable, or not JSON
        raise _fail("sso_provider_error", "The sign-in provider could not be reached") from exc
    if reply.status != 200 or not isinstance(data, dict):
        raise _fail("sso_provider_error", "The sign-in provider refused the request")
    return data


async def discover(issuer: str) -> dict[str, Any]:
    found = await _fetch_json("GET", issuer.rstrip("/") + "/.well-known/openid-configuration")
    if found.get("issuer") != issuer:
        raise _fail("sso_provider_error", "The provider reports a different issuer")
    for name in ("authorization_endpoint", "token_endpoint", "jwks_uri"):
        try:
            outbound.check_url(str(found.get(name, "")))
        except outbound.BlockedAddress as exc:
            raise _fail("sso_provider_error", f"The provider's {name} is not allowed") from exc
    return found


async def check_provider(issuer: str) -> str:
    try:
        await discover(issuer)
    except AppError as exc:
        return exc.message
    return ""


def callback_url(settings: Settings) -> str:
    return settings.public_api_url.rstrip("/") + "/auth/oidc/callback"


async def _config(session: AsyncSession, org_id: uuid.UUID) -> Integration:
    org = await session.get(Organisation, org_id)
    row = None
    if org is not None and org.deleted_at is None:
        row = await platform_repo.integration(session, org_id, "oidc")
    if row is None or not row.enabled:
        raise AppError(404, "not_configured", "Single sign-on is not set up here")
    return row


async def start(
    session: AsyncSession,
    settings: Settings,
    org_id: uuid.UUID,
    link_user_id: uuid.UUID | None = None,
) -> tuple[str, str]:
    """(provider URL, state). The caller binds the state to the browser with a cookie."""
    row = await _config(session, org_id)
    await session.commit()  # no connection is held while the provider answers
    provider = await discover(row.config["issuer"])
    state, nonce = security.new_url_token(), security.new_url_token()
    verifier = security.new_url_token() + security.new_url_token()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
    await access.set_tenant(session, org_id)
    await repo.add(
        session,
        OidcState(
            org_id=org_id,
            state_hash=security.hash_token(state),
            nonce=nonce[:64],
            verifier=encrypt(settings, "oidc-verifier", verifier),
            link_user_id=link_user_id,
            expires_at=datetime.now(UTC) + STATE_TTL,
        ),
    )
    query = urlencode(
        {
            "response_type": "code",
            "client_id": row.config["client_id"],
            "redirect_uri": callback_url(settings),
            "scope": "openid email profile",
            "state": state,
            "nonce": nonce[:64],
            "code_challenge": challenge.decode().rstrip("="),
            "code_challenge_method": "S256",
        }
    )
    endpoint = provider["authorization_endpoint"]
    return f"{endpoint}{'&' if '?' in endpoint else '?'}{query}", state


async def _exchange(
    settings: Settings, row: Integration, provider: dict[str, Any], code: str, verifier: str
) -> str:
    client_id = row.config["client_id"]
    secret = decrypt(settings, "integration", row.secret)
    form = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": callback_url(settings),
        "code_verifier": verifier,
    }
    headers = {"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"}
    methods = provider.get("token_endpoint_auth_methods_supported") or ["client_secret_basic"]
    if "client_secret_basic" in methods:
        pair = f"{quote(client_id, safe='')}:{quote(secret, safe='')}"
        headers["Authorization"] = "Basic " + base64.b64encode(pair.encode()).decode()
    else:
        form |= {"client_id": client_id, "client_secret": secret}
    answer = await _fetch_json(
        "POST", provider["token_endpoint"], headers=headers, content=urlencode(form).encode()
    )
    return str(answer.get("id_token", ""))


async def _claims(
    row: Integration, provider: dict[str, Any], token: str, nonce: str
) -> dict[str, Any]:
    keys = (await _fetch_json("GET", provider["jwks_uri"])).get("keys") or []
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") not in ALGORITHMS:
            raise jwt.InvalidAlgorithmError("algorithm not allowed")
        matching = [
            k for k in keys if k.get("kid") == header.get("kid") and k.get("use", "sig") == "sig"
        ]
        key = jwt.PyJWK(matching[0], algorithm=header["alg"])
        claims = jwt.decode(
            token,
            key.key,
            algorithms=[header["alg"]],
            audience=row.config["client_id"],
            issuer=row.config["issuer"],
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
            leeway=60,
        )
    except (jwt.PyJWTError, IndexError, KeyError, TypeError, ValueError) as exc:
        raise _fail("sso_invalid_token", "The sign-in response could not be verified") from exc
    if claims.get("nonce") != nonce:
        raise _fail("sso_invalid_token", "The sign-in response could not be verified")
    if claims.get("azp", row.config["client_id"]) != row.config["client_id"]:
        raise _fail("sso_invalid_token", "The sign-in response was meant for another application")
    return claims


async def finish(
    session: AsyncSession,
    settings: Settings,
    code: str,
    state: str,
    cookie_state: str | None,
    user_agent: str | None,
    signed_in: uuid.UUID | None,
) -> auth_service.IssuedTokens | None:
    """Tokens for a sign-in; None when an existing session just linked its account."""
    if not cookie_state or cookie_state != state:
        raise _fail("sso_state", "This sign-in was not started in this browser")
    pending = await platform_repo.oidc_state(session, security.hash_token(state))
    if pending is None or pending.expires_at <= datetime.now(UTC):
        raise _fail("sso_state", "This sign-in has expired; try again")
    org_id, nonce, link_user_id = pending.org_id, pending.nonce, pending.link_user_id
    verifier = decrypt(settings, "oidc-verifier", pending.verifier)
    row = await _config(session, org_id)
    await repo.delete(session, pending)  # one use
    await session.commit()  # spent even if what follows fails; no connection held meanwhile
    if link_user_id is not None and signed_in != link_user_id:
        raise _fail("sso_state", "Sign in again, then link single sign-on")
    provider = await discover(row.config["issuer"])
    token = await _exchange(settings, row, provider, code, verifier)
    claims = await _claims(row, provider, token, nonce)

    email = str(claims.get("email", "")).strip().lower()
    if claims.get("email_verified") is not True or email.count("@") != 1:
        raise _fail("sso_email_unverified", "The provider did not confirm your email address")
    if email.rsplit("@", 1)[1] not in row.config["domains"]:
        raise _fail("sso_domain", "That email domain is not allowed here")
    issuer, subject = row.config["issuer"], str(claims["sub"])[:255]
    identity = await platform_repo.sso_identity(session, org_id, issuer, subject)

    if link_user_id is not None:
        if identity and identity.user_id != link_user_id:
            raise _fail("sso_already_linked", "That sign-in belongs to another account")
        await access.set_tenant(session, org_id)
        if identity is None:
            await repo.add(
                session,
                SsoIdentity(org_id=org_id, issuer=issuer, subject=subject, user_id=link_user_id),
            )
        return None

    if identity is not None:
        user = await user_repo.get_by_id(session, identity.user_id)
    else:
        if signed_in is not None:
            raise _signed_in()
        if await user_repo.get_by_email(session, email):
            raise _fail(
                "sso_link_required",
                "An account with this email exists. Sign in with your password, "
                "then link single sign-on in the organisation settings",
            )
        user = await _provision(session, settings, row, email, str(claims.get("name", "")))
        await repo.add(
            session, SsoIdentity(org_id=org_id, issuer=issuer, subject=subject, user_id=user.id)
        )
        await org_repo.leave_tenant(session)  # sessions are not tenant data
    # Never swap a signed-in browser over to another account.
    if signed_in is not None and (user is None or signed_in != user.id):
        raise _signed_in()
    await _check_may_sign_in(session, user, org_id)
    security_event("sso_sign_in", org_id=org_id, user_id=user.id)
    return await auth_service.start_session(session, settings, user, user_agent, sso_org_id=org_id)


def _signed_in() -> AppError:
    return _fail("sso_signed_in", "You are signed in already; sign out first")


async def _check_may_sign_in(session: AsyncSession, user: User | None, org_id: uuid.UUID) -> None:
    if user is None:
        raise _fail("sso_no_access", "You do not have access to this organisation")
    memberships = await account_repo.memberships_of(session, user.id)
    active = {m.org_id for m, _ in memberships if m.status == "active"}
    if org_id not in active:
        raise _fail("sso_no_access", "You do not have access to this organisation")
    if active - {org_id}:
        raise _fail(
            "sso_other_organisations",
            "Your account belongs to other organisations too; sign in with your password",
        )
    mfa = await account_repo.get_mfa(session, user.id)
    if mfa is not None and mfa.enabled_at is not None:
        raise _fail("sso_mfa", "Your account uses two-step sign-in; use your password")


async def _provision(
    session: AsyncSession,
    settings: Settings,
    row: Integration,
    email: str,
    name: str,
) -> User:
    org_id = row.org_id
    now = datetime.now(UTC)
    invitations = [
        i for i in await org_repo.pending_invitations(session, org_id, email) if i.expires_at > now
    ]
    invitation = invitations[0] if invitations else None
    role = invitation.role if invitation else row.config.get("default_role")
    if role is None:
        raise _fail("sso_invitation_required", "Ask an administrator for an invitation")
    if role == "guest":
        raise _fail("sso_invitation_required", "Guests accept their invitation by email")
    user = await user_repo.create(
        session,
        email,
        security.hash_password(security.new_url_token()),  # unknown to everybody
        (name.strip() or email.split("@")[0])[:100],
    )
    if invitation:
        # Exactly what accepting it by hand would check and grant.
        await invitation_service.redeem(session, invitation, user.id)
    else:
        await access.set_tenant(session, org_id)
        await entitlements.require_room(session, org_id, "members")
        await repo.add(session, Membership(org_id=org_id, user_id=user.id, role=role))
    return user

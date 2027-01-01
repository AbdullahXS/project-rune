"""Password hashing (argon2id), access JWTs and opaque refresh tokens."""

import base64
import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher()  # argon2id defaults (RFC 9106 low-memory profile)
# Verified against when the user does not exist, so timing doesn't reveal account existence.
_DUMMY_HASH = _hasher.hash("rune-dummy-password-for-timing")

ALGORITHM = "HS256"


class TokenError(Exception):
    pass


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> tuple[bool, str | None]:
    """Returns (ok, new_hash_if_rehash_needed). Always does one argon2 verify."""
    try:
        _hasher.verify(password_hash or _DUMMY_HASH, password)
    except (VerificationError, InvalidHashError):
        return False, None
    if password_hash is None:
        return False, None
    new_hash = hash_password(password) if _hasher.check_needs_rehash(password_hash) else None
    return True, new_hash


def create_access_token(
    user_id: uuid.UUID,
    secret: str,
    ttl_seconds: int,
    now: datetime | None = None,
    sid: uuid.UUID | None = None,
) -> str:
    now = now or datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=ttl_seconds)).timestamp()),
        "jti": uuid.uuid4().hex,
        "typ": "access",
    }
    if sid is not None:
        payload["sid"] = str(sid)  # session (refresh-token family): revocation is immediate
    return jwt.encode(payload, secret, algorithm=ALGORITHM)


def decode_access_token(token: str, secret: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=[ALGORITHM],
            options={"require": ["sub", "exp", "iat", "jti", "typ"]},
        )
    except jwt.PyJWTError as exc:
        raise TokenError(str(exc)) from exc
    if payload.get("typ") != "access":
        raise TokenError("wrong token type")
    try:
        uuid.UUID(payload["sub"])
    except (ValueError, TypeError) as exc:
        raise TokenError("bad subject") from exc
    return payload


MFA_CHALLENGE_TTL_SECONDS = 300


def create_mfa_challenge(user_id: uuid.UUID, secret: str, password_fingerprint: str) -> str:
    """Short-lived proof that the password step passed; useless as an access token."""
    now = int(datetime.now(UTC).timestamp())
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + MFA_CHALLENGE_TTL_SECONDS,
        "typ": "mfa",
        "pv": password_fingerprint,
    }
    return jwt.encode(payload, secret, algorithm=ALGORITHM)


def decode_mfa_challenge(token: str, secret: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token, secret, algorithms=[ALGORITHM], options={"require": ["sub", "exp", "typ", "pv"]}
        )
    except jwt.PyJWTError as exc:
        raise TokenError(str(exc)) from exc
    if payload.get("typ") != "mfa":
        raise TokenError("wrong token type")
    return payload


def new_url_token() -> str:
    """256 random bits, URL-safe. Only its hash is ever stored."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def next_refresh_token(token: str, successor: uuid.UUID, secret: str) -> str:
    """The token that follows this one. The same each time, so that it can be given again to whoever
    did not hear it. Nobody can work it out without the old token, the database and the secret."""
    message = b"refresh:" + successor.bytes + token.encode()
    made = hmac.new(secret.encode(), message, hashlib.sha512).digest()[:48]
    return base64.urlsafe_b64encode(made).decode()


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# CSRF: cookie-authenticated, state-changing requests must carry this header.
CSRF_HEADER = "X-Rune-CSRF"
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def csrf_ok(method: str, used_cookie_auth: bool, header_value: str | None) -> bool:
    """A cross-site form/img/navigation cannot set custom headers; a cross-origin fetch/XHR
    that sets one triggers a CORS preflight, which only our allow-listed origins pass.
    So presence of the header proves the request came from our own origin's script."""
    if method.upper() in SAFE_METHODS or not used_cookie_auth:
        return True
    return header_value == "1"

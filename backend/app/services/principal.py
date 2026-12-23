"""Who is calling the public API: an API key, or an extension acting for a signed-in member.

Neither can do more than the person behind it: every call goes through the ordinary services as
that user, then this narrows it by scope and (for keys) workspace.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import Settings
from app.core.errors import AppError
from app.repositories import orgs as org_repo
from app.repositories import platform as platform_repo
from app.services import extension_catalogue
from app.services.access import ROLE_RANK

KEY_PREFIX = "rk_"
EXTENSION_TOKEN_TTL = timedelta(minutes=5)


@dataclass(frozen=True)
class Principal:
    kind: str  # "key" | "extension"
    id: uuid.UUID
    org_id: uuid.UUID
    user_id: uuid.UUID
    scopes: frozenset[str]
    workspace_ids: frozenset[uuid.UUID] | None = None

    @property
    def actor_id(self) -> uuid.UUID:
        """Who is acting: an installed extension is a different actor for each person."""
        return self.id if self.kind == "key" else uuid.uuid5(self.id, str(self.user_id))


def _invalid() -> AppError:
    return AppError(401, "invalid_token", "Invalid, expired or revoked credentials")


async def _member_role(session: AsyncSession, org_id: uuid.UUID, user_id: uuid.UUID) -> str:
    org = await org_repo.get_org(session, org_id)
    membership = await org_repo.get_membership(session, org_id, user_id) if org else None
    if membership is None or membership.status != "active":
        raise _invalid()
    return membership.role


async def _from_key(session: AsyncSession, token: str) -> Principal:
    key = await platform_repo.key_by_hash(session, security.hash_token(token))
    now = datetime.now(UTC)
    if key is None or key.revoked_at or (key.expires_at and key.expires_at <= now):
        raise _invalid()
    role = await _member_role(session, key.org_id, key.created_by)
    if ROLE_RANK[role] < ROLE_RANK[key.creator_role]:
        raise _invalid()  # the person who made it no longer holds that role
    if key.last_used_at is None or now - key.last_used_at > timedelta(minutes=1):
        key.last_used_at = now
        await session.flush()
    restricted = None
    if key.workspace_ids is not None:
        restricted = frozenset(uuid.UUID(w) for w in key.workspace_ids)
    return Principal("key", key.id, key.org_id, key.created_by, frozenset(key.scopes), restricted)


def extension_token(
    settings: Settings, install_id: uuid.UUID, org_id: uuid.UUID, user_id: uuid.UUID
) -> tuple[str, datetime]:
    expires = datetime.now(UTC) + EXTENSION_TOKEN_TTL
    payload = {
        "typ": "ext",
        "sub": str(user_id),
        "org": str(org_id),
        "ins": str(install_id),
        "exp": int(expires.timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=security.ALGORITHM), expires


async def _from_extension(session: AsyncSession, settings: Settings, token: str) -> Principal:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[security.ALGORITHM],
            options={"require": ["typ", "sub", "org", "ins", "exp"]},
        )
    except jwt.PyJWTError as exc:
        raise _invalid() from exc
    if payload["typ"] != "ext":
        raise _invalid()
    org_id, user_id = uuid.UUID(payload["org"]), uuid.UUID(payload["sub"])
    await _member_role(session, org_id, user_id)
    # Looked up on every call, so disabling, uninstalling or the kill switch act at once.
    install = await platform_repo.install_by_id(session, org_id, uuid.UUID(payload["ins"]))
    if (
        install is None
        or not install.enabled
        or extension_catalogue.available(settings, install.extension_id, install.version) is None
    ):
        raise _invalid()
    return Principal("extension", install.id, org_id, user_id, frozenset(install.permissions))


async def authenticate(session: AsyncSession, settings: Settings, token: str) -> Principal:
    if token.startswith(KEY_PREFIX):
        return await _from_key(session, token)
    return await _from_extension(session, settings, token)

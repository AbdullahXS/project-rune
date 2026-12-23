"""API keys: admins only, the secret is shown once and only its hash is kept."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.errors import AppError
from app.models import ApiKey, Workspace
from app.repositories import base as repo
from app.services import access, entitlements, scopes
from app.services.activity_service import record_activity
from app.services.principal import KEY_PREFIX
from app.services.security_events import security_event


async def list_keys(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> list[ApiKey]:
    await access.authorize_org(session, user_id, org_id, "admin")
    return await repo.list_in_org(session, ApiKey, org_id)


async def create_key(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    name: str,
    wanted: list[str],
    workspace_ids: list[uuid.UUID] | None,
    expires_in_days: int | None,
) -> tuple[ApiKey, str]:
    ctx = await access.authorize_org(session, user_id, org_id, "admin")
    if bad := scopes.unknown(wanted):
        raise AppError(422, "unknown_scope", "Unknown scope", bad)
    await entitlements.require_feature(session, ctx.org, "api")
    for workspace_id in workspace_ids or []:
        if await repo.get_in_org(session, Workspace, org_id, workspace_id) is None:
            raise access.not_found("Workspace not found")
    token = KEY_PREFIX + security.new_url_token()
    expires = None
    if expires_in_days:
        expires = datetime.now(UTC) + timedelta(days=expires_in_days)
    key = await repo.add(
        session,
        ApiKey(
            org_id=org_id,
            name=name,
            prefix=token[:10],
            token_hash=security.hash_token(token),
            scopes=sorted(set(wanted)),
            workspace_ids=None if workspace_ids is None else [str(w) for w in workspace_ids],
            creator_role=ctx.role,
            created_by=user_id,
            expires_at=expires,
        ),
    )
    await record_activity(
        session,
        org_id=org_id,
        actor_id=user_id,
        verb="api_key.created",
        object_type="api_key",
        object_id=key.id,
        meta={"name": name, "scopes": key.scopes},
    )
    security_event("api_key_created", org_id=org_id, user_id=user_id, key_id=key.id)
    return key, token


async def revoke_key(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, key_id: uuid.UUID
) -> None:
    await access.authorize_org(session, user_id, org_id, "admin")
    key = await repo.get_in_org(session, ApiKey, org_id, key_id)
    if key is None:
        raise access.not_found("Key not found")
    if key.revoked_at is None:
        await repo.update(session, key, {"revoked_at": datetime.now(UTC)})
        await record_activity(
            session,
            org_id=org_id,
            actor_id=user_id,
            verb="api_key.revoked",
            object_type="api_key",
            object_id=key.id,
            meta={"name": key.name},
        )
        security_event("api_key_revoked", org_id=org_id, user_id=user_id, key_id=key.id)

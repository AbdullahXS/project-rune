"""What /v1 does beyond calling the ordinary services: pin everything to the caller's
organisation, and make writes safe to retry."""

import hashlib
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Client, Project, Workspace
from app.repositories import base as repo
from app.repositories import platform as platform_repo
from app.services import access
from app.services.pagination import decode_cursor, page
from app.services.principal import Principal


async def project_of(
    session: AsyncSession, caller: Principal, project_id: uuid.UUID, level: str = "view"
) -> Project:
    """The member behind a key may belong to other organisations: the key must not."""
    project, ctx = await access.authorize_project(session, caller.user_id, project_id, level)
    if ctx is None or project.org_id != caller.org_id:
        raise access.not_found("Project not found")
    return project


async def _visible_client_ids(session: AsyncSession, caller: Principal) -> list[uuid.UUID] | None:
    """None: every client. A restricted key sees only the clients of its workspaces."""
    ctx = await access.authorize_org(session, caller.user_id, caller.org_id, "viewer")
    if ctx.limit is None:
        return None
    levels = await access.workspace_levels(session, ctx)
    rows = await repo.list_in_org(session, Workspace, caller.org_id, Workspace.id.in_(list(levels)))
    return [w.client_id for w in rows if w.client_id]


async def list_clients(
    session: AsyncSession, caller: Principal, limit: int, cursor: str | None
) -> tuple[list[Client], str | None]:
    after = decode_cursor(cursor)
    only = await _visible_client_ids(session, caller)
    rows = await platform_repo.clients_page(session, caller.org_id, only, limit + 1, after)
    return page(rows, limit)


async def get_client(session: AsyncSession, caller: Principal, client_id: uuid.UUID) -> Client:
    only = await _visible_client_ids(session, caller)
    row = await repo.get_in_org(session, Client, caller.org_id, client_id)
    if row is None or (only is not None and row.id not in only):
        raise access.not_found("Client not found")
    return row


async def idempotent(
    session: AsyncSession,
    caller: Principal,
    key: str | None,
    fingerprint: bytes,
    status: int,
    produce: Callable[[], Awaitable[Any]],
    recheck: Callable[[str], Awaitable[Any]],
) -> tuple[int, Any]:
    """Run `produce` once per (caller, key). It returns a JSON-ready body.

    The reservation commits or rolls back with the work itself, so a failed request can be
    retried and a concurrent duplicate waits for the first and then replays it.
    """
    if key is None:
        return status, await produce()
    if not 1 <= len(key) <= 200:
        raise AppError(422, "bad_idempotency_key", "Idempotency-Key is 1 to 200 characters")
    digest = hashlib.sha256(fingerprint).hexdigest()
    await access.set_tenant(session, caller.org_id)
    row_id = await platform_repo.reserve_idempotency(
        session, org_id=caller.org_id, principal_id=caller.actor_id, key=key, request_hash=digest
    )
    if row_id is None:
        stored = await platform_repo.idempotency(session, caller.org_id, caller.actor_id, key)
        if stored is None or stored.request_hash != digest or stored.status is None:
            raise AppError(
                422,
                "idempotency_key_reuse",
                "This Idempotency-Key was used for a different request",
            )
        # What the caller may no longer see is not repeated to them.
        await recheck(stored.response["id"])
        return stored.status, stored.response
    body = await produce()
    await platform_repo.finish_idempotency(session, row_id, status, body)
    return status, body

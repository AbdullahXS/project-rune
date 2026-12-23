"""Global search over what the caller can see. Titles only; no content leaks into results."""

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories import resources as resource_repo
from app.repositories import search as search_repo
from app.services import access

GUEST_TYPES = ("project", "request", "resource")
TYPES = ("project", "job", "request", "client", "resource", "delivery")


async def search(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    query: str,
    types: list[str] | None,
    limit: int,
) -> list[dict[str, Any]]:
    ctx = await access.authorize_org(session, user_id, org_id)
    levels = await access.workspace_levels(session, ctx)
    allowed = GUEST_TYPES if ctx.is_guest else TYPES
    wanted = [t for t in allowed if not types or t in types]
    hits: list[dict[str, Any]] = []
    for kind in wanted:
        if kind == "resource":
            scope = resource_repo.Scope(org_id, list(levels), ctx.sees_org_wide)
            rows = await resource_repo.search(
                session, scope, resource_repo.Filters(text=query), limit
            )
            found = [(r.id, r.name, r.workspace_id) for r, _ in rows]
        else:
            found = await search_repo.titles(session, kind, org_id, list(levels), query, limit)
        hits += [
            {"type": kind, "id": row_id, "title": title, "workspace_id": workspace_id}
            for row_id, title, workspace_id in found
        ]
    return hits

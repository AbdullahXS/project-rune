"""Who else has a cloud project open. A tab says so again every few seconds, or it is gone."""

import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Project
from app.repositories import presence as presence_repo
from app.services import access, live
from app.services.access import OrgContext

# A tab repeats itself every 8 seconds, so a closed one is gone within 30 even if it said nothing.
TTL = timedelta(seconds=20)


async def _announce(session: AsyncSession, project: Project) -> None:
    await live.publish(
        session,
        "presence",
        org_id=project.org_id,
        workspace_id=project.workspace_id,
        object_type="project",
        object_id=project.id,
    )


async def _can_edit(session: AsyncSession, ctx: OrgContext, project: Project) -> bool:
    try:
        await access.authorize_workspace(session, ctx, project.workspace_id, "edit")
    except AppError:
        return False
    return True


async def here(
    session: AsyncSession,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    tab_id: str,
    page_id: str,
    selected: list[str],
) -> list[dict[str, Any]]:
    """Says "I am here" and returns everyone else, one entry per person.

    Guests learn that somebody is there, not who, and not what they have picked."""
    project, ctx = await access.authorize_project(session, user_id, project_id)
    if ctx is None:
        return []  # a personal project is nobody else's
    await presence_repo.purge(session, project.id, TTL)
    before = await presence_repo.find(session, project.id, user_id, tab_id)
    changed = before is None or before.page_id != page_id or before.selected != selected
    await presence_repo.upsert(
        session,
        org_id=ctx.org_id,
        project_id=project.id,
        user_id=user_id,
        tab_id=tab_id,
        page_id=page_id,
        selected=selected,
        can_edit=await _can_edit(session, ctx, project),
    )
    if changed:
        await _announce(session, project)
    hidden = ctx.is_guest
    people: dict[uuid.UUID, dict[str, Any]] = {}
    for row, name in await presence_repo.others(session, project.id, user_id):
        person = people.setdefault(
            row.user_id,
            {
                "user_id": row.user_id,
                "name": "Member" if hidden or not name else name,
                "pages": [],
            },
        )
        if row.page_id and not any(p["page_id"] == row.page_id for p in person["pages"]):
            person["pages"].append(
                {
                    "page_id": row.page_id,
                    "can_edit": row.can_edit,
                    "selected": [] if hidden else row.selected,
                }
            )
    return list(people.values())


async def leave(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, tab_id: str
) -> None:
    project, ctx = await access.authorize_project(session, user_id, project_id)
    if ctx is not None and await presence_repo.remove(session, project.id, user_id, tab_id):
        await _announce(session, project)

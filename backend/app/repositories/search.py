import uuid

from sqlalchemy import null, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Client, Delivery, Job, Project, Request

_SOURCES = {
    "project": (Project, Project.name),
    "job": (Job, Job.title),
    "request": (Request, Request.title),
    "client": (Client, Client.name),
    "delivery": (Delivery, Delivery.title),
}


async def titles(
    session: AsyncSession,
    kind: str,
    org_id: uuid.UUID,
    workspace_ids: list[uuid.UUID],
    query: str,
    limit: int,
) -> list[tuple[uuid.UUID, str, uuid.UUID | None]]:
    model, title = _SOURCES[kind]
    scoped = hasattr(model, "workspace_id")
    workspace = model.workspace_id if scoped else null().label("workspace_id")
    stmt = select(model.id, title, workspace).where(
        model.org_id == org_id, title.icontains(query, autoescape=True)
    )
    if scoped:
        stmt = stmt.where(model.workspace_id.in_(workspace_ids))
    if model is Project:
        stmt = stmt.where(Project.deleted_at.is_(None))
    stmt = stmt.order_by(model.created_at.desc(), model.id).limit(limit)
    return [(a, b, c) for a, b, c in (await session.execute(stmt)).all()]

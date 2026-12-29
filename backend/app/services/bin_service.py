"""Recently deleted: bring it back, or remove it for good.

Deleting keeps everything for `deleted_keep_days` and writes the day it goes on the row itself
(`erase_after`). A daily job removes what is due by that day and nothing else, so a row without one
is never touched, and with `deleted_keep_days = 0` the job does not run at all. The
files of a project or library item follow with the next collection of unused files, those of an
organisation at the same moment. What was delivered stays in the record of the delivery, because
the client has it too; the record then says that its design is gone.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.errors import AppError
from app.core.logging import get_logger
from app.models import Organisation, Project, Resource, User
from app.repositories import base as repo
from app.repositories import deleted as deleted_repo
from app.repositories import queue as queue_repo
from app.services import access, account_service, queue, security_events
from app.services.access import OrgContext
from app.services.activity_service import record_activity
from app.services.keeping import BROUGHT_BACK
from app.services.upload_service import parts_of
from app.storage import Storage, create_storage, part_key, takeout_key

ERASE = "deleted.erase"
ERASE_ORG = "deleted.erase_org"
EVERY = timedelta(hours=24)
BATCH = 50
LISTED = 200


def _erase_on(settings: Settings, row: Any) -> datetime | None:
    return row.erase_after if settings.deleted_keep_days else None


async def listing(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, org_id: uuid.UUID | None
) -> dict[str, Any]:
    """What this person could bring back: their own projects, or an organisation's things they
    may edit."""
    found: list[tuple[str, Any]] = []
    if org_id is None:
        rows = await deleted_repo.projects(session, None, user_id, [], LISTED)
        found = [("project", r) for r in rows]
    else:
        ctx = await access.authorize_org(session, user_id, org_id)
        levels = await access.workspace_levels(session, ctx)
        ids = [w for w, level in levels.items() if level == "edit"]
        wide = ctx.sees_org_wide and ctx.at_least("creator")
        rows = await deleted_repo.projects(session, org_id, user_id, ids, LISTED)
        found = [("project", r) for r in rows]
        rows = await deleted_repo.resources(session, org_id, ids, wide, LISTED)
        found += [("resource", r) for r in rows]
    found.sort(key=lambda pair: pair[1].deleted_at, reverse=True)
    return {
        "days": settings.deleted_keep_days,
        "items": [
            {
                "kind": kind,
                "id": row.id,
                "name": row.name,
                "workspace_id": row.workspace_id,
                "deleted_at": row.deleted_at,
                "erase_on": _erase_on(settings, row),
            }
            for kind, row in found[:LISTED]
        ],
    }


async def _deleted(
    session: AsyncSession, user_id: uuid.UUID, kind: str, row_id: uuid.UUID, role: str = "guest"
) -> tuple[Project | Resource, OrgContext | None]:
    missing = access.not_found("Nothing with that name was deleted")
    row = await deleted_repo.one(session, kind, row_id)
    if row is None:
        raise missing
    if row.org_id is None:
        if row.owner_id != user_id:
            raise missing
        return row, None
    try:
        ctx = await access.authorize_org(session, user_id, row.org_id)
        await access.authorize_library(session, ctx, row.workspace_id, "edit")
    except AppError as exc:
        if exc.status_code == 404:
            raise missing from exc
        raise
    access.require_role(ctx, role)
    return row, ctx


async def restore(session: AsyncSession, user_id: uuid.UUID, kind: str, row_id: uuid.UUID) -> None:
    """A site that was taken off when its project was deleted stays off."""
    row, ctx = await _deleted(session, user_id, kind, row_id)
    await repo.update(session, row, BROUGHT_BACK)
    if ctx is not None:
        await record_activity(
            session,
            org_id=ctx.org_id,
            actor_id=user_id,
            verb=f"{kind}.restored",
            object_type=kind,
            object_id=row.id,
            workspace_id=row.workspace_id,
            meta={"name": row.name},
        )


async def _erase_row(session: AsyncSession, kind: str, row_id: uuid.UUID) -> None:
    if kind == "project":
        await deleted_repo.erase_project(session, row_id)
    else:
        await deleted_repo.erase_resource(session, row_id)


async def erase_now(
    session: AsyncSession, user_id: uuid.UUID, kind: str, row_id: uuid.UUID
) -> None:
    """Cannot be undone, so in an organisation it takes a manager."""
    row, ctx = await _deleted(session, user_id, kind, row_id, "manager")
    await _erase_row(session, kind, row.id)
    security_events.security_event(f"{kind}_erased", object_id=row_id, user_id=user_id)
    if ctx is not None:
        await security_events.record(session, ctx.org_id, user_id, f"{kind}.erased", kind, row_id)


# Organisations


async def deleted_organisations(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID
) -> list[dict[str, Any]]:
    return [
        {
            "id": org.id,
            "name": org.name,
            "client_links": await deleted_repo.client_links(session, org.id, datetime.now(UTC)),
            "deleted_at": org.deleted_at,
            "erase_on": _erase_on(settings, org),
        }
        for org in await deleted_repo.organisations_of(session, user_id)
    ]


async def client_links(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> int:
    await access.authorize_org(session, user_id, org_id, "owner")
    return await deleted_repo.client_links(session, org_id, datetime.now(UTC))


async def review_links(session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID) -> int:
    """For whoever may delete the project."""
    await access.authorize_project(session, user_id, project_id, "edit")
    return await deleted_repo.review_links(session, project_id, datetime.now(UTC))


async def _deleted_org(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> Organisation:
    for org in await deleted_repo.organisations_of(session, user_id):
        if org.id == org_id:
            return org
    raise access.not_found("Organisation not found")


async def restore_organisation(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> None:
    org = await _deleted_org(session, user_id, org_id)
    await repo.update(session, org, BROUGHT_BACK)
    await security_events.record(session, org_id, user_id, "organisation.restored")


async def erase_organisation_now(
    session: AsyncSession, user: User, org_id: uuid.UUID, password: str
) -> None:
    account_service.confirm_password(user, password)
    org = await _deleted_org(session, user.id, org_id)
    security_events.security_event("organisation_erase_asked", org_id=org.id, user_id=user.id)
    await queue.enqueue(session, ERASE_ORG, {"org_id": str(org.id)})


async def _erase_org(
    storage: Storage,
    factory: async_sessionmaker[AsyncSession],
    org_id: uuid.UUID,
    due_by: datetime | None = None,
) -> bool:
    """Files first: if this stops half-way the organisation is still marked deleted, and the next
    run finishes it. The other way round, files could stay that nothing names any more."""
    async with factory() as session, session.begin():
        org = await deleted_repo.claim(session, Organisation, org_id, due_by)
        if org is None:
            return False
        keys = await deleted_repo.stored_keys(session, org_id)
        for upload in await deleted_repo.uploads_of(session, org_id):
            keys += [part_key(upload.id, n) for n in range(parts_of(upload.bytes))]
        keys += [takeout_key(t.id) for t in await deleted_repo.takeouts_of(session, org_id)]
        for key in keys:
            await storage.delete(key)
        await deleted_repo.erase_organisation(session, org_id)
    security_events.security_event("organisation_erased", org_id=org_id, files=len(keys))
    return True


@queue.handler(ERASE_ORG)
async def erase_org_job(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    storage = create_storage(ctx.settings)
    await _erase_org(storage, ctx.session_factory, uuid.UUID(payload["org_id"]))


# The daily job


async def erase_due(
    settings: Settings,
    storage: Storage,
    factory: async_sessionmaker[AsyncSession],
    now: datetime | None = None,
) -> dict[str, int]:
    """One transaction for each thing, so a stop half-way loses nothing."""
    now = now or datetime.now(UTC)
    counts = {"organisations": 0, "projects": 0, "resources": 0}
    if not settings.deleted_keep_days:
        return counts
    for org_id in await _due(factory, Organisation, now):
        counts["organisations"] += await _erase_org(storage, factory, org_id, now)
    for kind, model in deleted_repo.MODELS.items():
        erased = BATCH
        while erased:
            erased = 0
            for row_id in await _due(factory, model, now):
                erased += await _erase_due_row(factory, kind, model, row_id, now)
            counts[f"{kind}s"] += erased
    get_logger().info("deleted_erased", **counts)
    return counts


async def _due(
    factory: async_sessionmaker[AsyncSession], model: Any, now: datetime
) -> list[uuid.UUID]:
    async with factory() as session:
        return await deleted_repo.due(session, model, now, BATCH)


async def _erase_due_row(
    factory: async_sessionmaker[AsyncSession],
    kind: str,
    model: Any,
    row_id: uuid.UUID,
    now: datetime,
) -> bool:
    async with factory() as session, session.begin():
        row = await deleted_repo.claim(session, model, row_id, now)
        if row is None:
            return False
        org_id = row.org_id
        await _erase_row(session, kind, row_id)
        security_events.security_event(f"{kind}_erased", object_id=row_id)
        if org_id is not None:
            await security_events.record(
                session, org_id, None, f"{kind}.erased", kind, row_id, {"when_due": True}
            )
    return True


@queue.handler(ERASE)
async def erase_job(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    await erase_due(ctx.settings, create_storage(ctx.settings), ctx.session_factory)


async def schedule(settings: Settings, session: AsyncSession, now: datetime) -> None:
    if settings.deleted_keep_days and not await queue_repo.queued_since(
        session, ERASE, now - EVERY
    ):
        await queue.enqueue(session, ERASE, {})

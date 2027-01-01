"""What visitors leave behind and who may see it: form messages and visit counts (ADR-0035).

Nothing about a visitor is kept. A message is what was typed; a count is a number per page and day.
"""

import csv
import io
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import FormMessage, Project, Publication
from app.repositories import publications as publication_repo
from app.repositories import visitors as visitor_repo
from app.services import access, activity_service, queue
from app.services.security_events import security_event

TELL = "visitors.tell"
MAX_KEPT = 1000
PAGE_SIZE = 100
VISIT_DAYS = 400
NOTIFY_EVERY = timedelta(minutes=10)

# What a browser name says about itself. Not a proof of anything.
_ROBOT = re.compile(
    r"bot|crawl|spider|slurp|preview|fetch|monitor|scan|headless|curl|wget|python|java/|http"
    r"|lighthouse|pingdom|uptime"
)
# A spreadsheet runs a cell that starts like this.
_FORMULA = ("=", "+", "-", "@", "\t", "\r", "\n")


def is_robot(user_agent: str, purpose: str = "") -> bool:
    agent = user_agent.strip().lower()
    return not agent or bool(_ROBOT.search(agent)) or "prefetch" in purpose.lower()


async def count(session: AsyncSession, site: Publication, page: str) -> None:
    await visitor_repo.count_visit(session, site.id, site.org_id, datetime.now(UTC).date(), page)


async def receive(
    session: AsyncSession, site: Publication, page: str, answers: list[list[str]]
) -> bool:
    """Keeps a message and leaves word for those who may read it. False: the box is full."""
    # One at a time: messages that arrive together would all find the last free place.
    await publication_repo.hold(session, site.id)
    kept = await visitor_repo.message_count(session, site.id)
    if kept >= MAX_KEPT:
        return False
    # By the clock, not since the last message: a steady stream would never be told again.
    now = datetime.now(UTC)
    since = now - timedelta(seconds=now.timestamp() % NOTIFY_EVERY.total_seconds())
    quiet = await visitor_repo.message_since(session, site.id, since)
    # Not read back: the publishing server may leave a message, not read what is in one.
    session.add(FormMessage(org_id=site.org_id, publication_id=site.id, page=page, answers=answers))
    await session.flush()
    if kept + 1 == MAX_KEPT:
        await queue.enqueue(session, TELL, {"publication_id": str(site.id), "full": True})
    elif not quiet:
        await queue.enqueue(session, TELL, {"publication_id": str(site.id), "full": False})
    return True


@queue.handler(TELL)
async def tell(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    """In the worker: the publishing server may not read who the members are."""
    async with ctx.session_factory() as session, session.begin():
        session.info["settings"] = ctx.settings
        site = await session.get(Publication, uuid.UUID(payload["publication_id"]))
        if site is None:
            return
        if payload["full"]:
            text = "New messages are refused until you delete some"
            await _tell(session, site, "Message box full", text)
        else:
            await _tell(session, site, "New message")


async def _tell(session: AsyncSession, site: Publication, what: str, text: str = "") -> None:
    project = await session.get(Project, site.project_id)
    if project is None:
        return
    readers = []
    for user_id in {site.published_by, project.owner_id} - {None}:
        try:
            await access.authorize_messages(session, user_id, project.id)
        except AppError:
            continue
        readers.append(user_id)
    # Nothing the visitor wrote goes into it: it may also go out by email.
    await activity_service.notify(
        session,
        user_ids=readers,
        org_id=project.org_id,
        kind="form_message",
        title=f"{what}: {project.name}",
        body=text,
        object_type="project",
        object_id=project.id,
    )


async def _readable(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID
) -> Publication:
    await access.authorize_messages(session, user_id, project_id)
    site = await publication_repo.of_project(session, project_id)
    if site is None:
        raise access.not_found("This project has not been published")
    return site


async def messages(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, offset: int
) -> dict[str, Any]:
    site = await _readable(session, user_id, project_id)
    rows = await visitor_repo.messages(session, site.id, offset=offset, limit=PAGE_SIZE)
    total = await visitor_repo.message_count(session, site.id)
    return {
        "total": total,
        "full": total >= MAX_KEPT,
        "keep_days": site.message_days,
        "messages": [
            {
                "id": m.id,
                "page": m.page,
                "created_at": m.created_at,
                "answers": [{"label": label, "value": value} for label, value in m.answers],
            }
            for m in rows
        ],
    }


def _cell(value: str) -> str:
    return f"'{value}" if value.startswith(_FORMULA) else value


async def export_csv(session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID) -> str:
    """One row a message, one column a label. Safe to open in a spreadsheet."""
    site = await _readable(session, user_id, project_id)
    rows = await visitor_repo.messages(session, site.id)
    labels = list(dict.fromkeys(label for m in rows for label, _ in m.answers))
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Received", "Page", *map(_cell, labels)])
    for m in rows:
        given: dict[str, str] = {}
        for label, value in m.answers:
            given[label] = f"{given[label]}\n{value}" if label in given else value
        writer.writerow(
            [
                m.created_at.strftime("%Y-%m-%d %H:%M:%S"),
                m.page,
                *(_cell(given.get(label, "")) for label in labels),
            ]
        )
    security_event("form_messages_exported", user_id=user_id, publication_id=site.id)
    return out.getvalue()


async def delete(
    session: AsyncSession,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    message_id: uuid.UUID | None = None,
) -> None:
    """One message, or all of them."""
    site = await _readable(session, user_id, project_id)
    if not await visitor_repo.delete_messages(session, site.id, message_id) and message_id:
        raise access.not_found("That message is gone already")
    security_event("form_messages_deleted", user_id=user_id, publication_id=site.id)


async def visits(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, days: int
) -> dict[str, Any]:
    await access.authorize_publishing(session, user_id, project_id, change=False)
    site = await publication_repo.of_project(session, project_id)
    if site is None:
        raise access.not_found("This project has not been published")
    since = datetime.now(UTC).date() - timedelta(days=days - 1)
    return {
        "counting": site.count_visits,
        "rows": [
            {"day": day, "page": page, "views": views}
            for day, page, views in await visitor_repo.visits(session, site.id, since)
        ],
    }


async def purge(session: AsyncSession, now: datetime) -> None:
    await visitor_repo.purge(session, now, VISIT_DAYS)

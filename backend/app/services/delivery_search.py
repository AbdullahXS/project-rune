"""Finding what was ever delivered, and one list of everything that is out of date.

Comparing a file with its design reads the whole design, so the result is kept with the file and
worked out again only when the design has a newer revision.
"""

import asyncio
import re
import time
import uuid
from datetime import UTC, date, datetime, timedelta
from datetime import time as clock
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Delivery, DeliveryItem
from app.repositories import delivery as delivery_repo
from app.repositories import delivery_search as search_repo
from app.repositories.delivery_search import Filters
from app.services import access, delivery_service
from app.services.access import OrgContext
from app.services.delivery_contents import asset_print, changes, contents_of
from app.services.delivery_scope import Scope
from app.services.pagination import decode_cursor, encode_cursor

# How long one request may spend comparing; the answer says how much is left.
CHECK_SECONDS = 8.0
MAX_CHANGES = 50
# Distance in OKLab at which two colours still read as the same one.
NEAR = 0.035
_HEX = re.compile(r"^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")


def _oklab(value: str) -> tuple[float, float, float] | None:
    match = _HEX.match(value.strip())
    if match is None:
        return None
    digits = match.group(1)
    if len(digits) < 6:
        digits = "".join(c * 2 for c in digits)
    rgb = [int(digits[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)
    long = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    middle = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    short = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (
        0.2104542553 * long + 0.793617785 * middle - 0.0040720468 * short,
        1.9779984951 * long - 2.428592205 * middle + 0.4505937099 * short,
        0.0259040371 * long + 0.7827717662 * middle - 0.808675766 * short,
    )


def near_colours(wanted: str, known: list[str]) -> tuple[str, ...]:
    """Those of `known` that a person would call the same colour."""
    target = _oklab(wanted)
    if target is None:
        raise AppError(422, "bad_colour", "Give the colour as #RRGGBB")
    out = []
    for label in known:
        lab = _oklab(label)
        if lab and sum((a - b) ** 2 for a, b in zip(lab, target, strict=True)) <= NEAR**2:
            out.append(label)
    return tuple(out)


def _excerpt(text: str, wanted: str, around: int = 40) -> str:
    """The words around the match, in one line."""
    at = max(text.lower().find(wanted.lower()), 0)
    start, end = max(at - around, 0), at + len(wanted) + around
    shown = " ".join(text[start:end].split())
    return f"{'…' if start else ''}{shown}{'…' if end < len(text) else ''}"


async def _staff(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> tuple[OrgContext, dict[uuid.UUID, str]]:
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    return ctx, await access.workspace_levels(session, ctx)


async def compare(session: AsyncSession, org_id: uuid.UUID, workspace_ids: list[uuid.UUID]) -> int:
    """Brings the comparisons up to date, within a time limit. Returns the designs left over."""
    projects = await search_repo.unchecked(session, org_id, workspace_ids)
    started = time.monotonic()
    while projects and time.monotonic() - started < CHECK_SECONDS:
        project_id = projects.pop(0)
        found = await search_repo.design(session, org_id, project_id)
        if found is None:
            continue
        revision, document = found
        items = await search_repo.to_compare(session, org_id, workspace_ids, project_id, revision)
        now: dict[Scope, list[dict[str, Any]]] = {}
        for item_id, recipe in items:
            scope = Scope.of(recipe)
            gone = scope.gone(document)
            if scope not in now:
                now[scope] = [] if gone else await asyncio.to_thread(contents_of, document, scope)
            sent = (await delivery_repo.contents(session, [item_id])).get(item_id, [])
            different = await asyncio.to_thread(changes, sent, now[scope])
            await search_repo.note(session, item_id, revision, different[:MAX_CHANGES], gone)
    return len(projects)


def _state(item: DeliveryItem, project_gone: bool, replaced: bool) -> str | None:
    if replaced:
        return "replaced"
    if item.snapshot_id is None or project_gone or item.checked_revision is None:
        return None
    return "changed" if item.checked_changes else "current"


def _entry(row: Any, people: dict[uuid.UUID, list[tuple[str, str]]]) -> dict[str, Any]:
    delivery: Delivery
    item: DeliveryItem
    delivery, item, client, project_name, project_gone, replaced = row
    return {
        "delivery_id": delivery.id,
        "title": delivery.title,
        "sent_at": delivery.sent_at,
        "workspace_id": delivery.workspace_id,
        "client": client,
        "recipients": [{"name": n, "email": e} for n, e in people.get(delivery.id, [])],
        "item_id": item.id,
        "name": item.name,
        "path": item.path or item.name,
        "format": item.format,
        "width": item.width,
        "height": item.height,
        "project_id": None if project_gone else item.project_id,
        "project_name": None if project_gone else project_name,
        "intended": item.intended_at is not None,
        "state": _state(item, project_gone, replaced),
    }


async def find(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    *,
    text: str | None,
    colour: str | None,
    font: str | None,
    picture: str | None,
    client_id: uuid.UUID | None,
    workspace_id: uuid.UUID | None,
    project_id: uuid.UUID | None,
    recipient: str | None,
    since: date | None,
    until: date | None,
    limit: int,
    cursor: str | None,
) -> tuple[list[dict[str, Any]], str | None]:
    after = decode_cursor(cursor)
    _, levels = await _staff(session, user_id, org_id)
    ids = list(levels)
    text, font, recipient = ((v or "").strip() or None for v in (text, font, recipient))
    filters = Filters(
        text=text,
        colours=near_colours(colour, await search_repo.colours(session, org_id, ids))
        if colour
        else None,
        font=font,
        picture=asset_print(picture) if picture else None,
        client_id=client_id,
        workspace_id=workspace_id,
        project_id=project_id,
        recipient=recipient,
        since=datetime.combine(since, clock.min, UTC) if since else None,
        until=datetime.combine(until + timedelta(days=1), clock.min, UTC) if until else None,
    )
    await compare(session, org_id, ids)
    rows = await search_repo.find(session, org_id, ids, filters, limit + 1, after)
    more = len(rows) > limit
    rows = rows[:limit]
    people = await search_repo.recipients(session, org_id, {r[0].id for r in rows})
    found = await search_repo.matches(session, [r[1].id for r in rows], filters)
    out = []
    for row in rows:
        entry = _entry(row, people)
        entry["found"] = [
            {
                "kind": m["kind"],
                "label": _excerpt(m["text"], text) if m["text"] and text else m["label"],
            }
            for m in found.get(row[1].id, [])
        ]
        out.append(entry)
    return out, encode_cursor(rows[-1][0].sent_at, rows[-1][1].id) if more else None


async def outdated(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    project_id: uuid.UUID | None,
    limit: int,
) -> dict[str, Any]:
    """`unchecked` designs could not be compared in time: ask again for the rest."""
    _, levels = await _staff(session, user_id, org_id)
    ids = list(levels)
    left = await compare(session, org_id, ids)
    rows, total = await search_repo.outdated(session, org_id, ids, project_id, limit)
    deliveries = {r[0].id for r in rows}
    people = await search_repo.recipients(session, org_id, deliveries)
    drafts = await search_repo.open_drafts(session, org_id, deliveries)
    return {
        "items": [
            {
                **_entry(row, people),
                "changes": row[1].checked_changes,
                "remakable": levels[row[0].workspace_id] == "edit"
                and not row[1].page_gone
                and delivery_service.export_of(row[1]) is not None,
                "draft_id": drafts.get(row[0].id),
            }
            for row in rows
        ],
        "total": total,
        "unchecked": left,
    }

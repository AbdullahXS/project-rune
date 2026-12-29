"""Licences of what is in a delivered file: unknown, ended, or ending soon.

A file keeps the credits its materials had when it was made. A credit that was filled in or
prolonged in the design since then counts instead, so nobody is asked about what is settled.
The Studio has the same rule for a whole project in `src/licences/check.ts`.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import DeliveryItem, Project
from app.repositories import base as repo
from app.repositories import delivery as delivery_repo
from app.services.activity_service import notify

SOON = timedelta(days=30)
_ORDER = ("ended", "ending", "unknown")
_AT_ONCE = 200


def credits_now(document: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """The credits in the design as it is, by the hash of the file they are about."""
    out = {}
    for asset in ((document or {}).get("assets") or {}).values():
        sha = (asset.get("storage") or {}).get("sha256")
        if sha and asset.get("credit"):
            out[sha] = asset["credit"]
    return out


def _day(value: Any) -> date | None:
    try:
        return date.fromisoformat(value) if value else None
    except (TypeError, ValueError):
        return None


def findings(
    materials: list[dict[str, Any]] | None, today: date, now: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    """What has ended first, then what ends soon, then what nobody knows."""
    out = []
    for entry in materials or []:
        if entry.get("origin") is None:
            continue  # a font of the system or of Google: no file of the project
        credit = now.get(entry.get("sha256") or "", {})
        until = _day(credit.get("until") or entry.get("until"))
        known = (credit.get("license") or "").strip() or entry.get("licence")
        if until is not None and until < today:
            kind = "ended"
        elif until is not None and until <= today + SOON:
            kind = "ending"
        elif not known and entry["origin"] != "generated":
            kind = "unknown"
        else:
            continue
        out.append(
            {"name": entry["name"], "kind": kind, "until": None if kind == "unknown" else until}
        )
    return sorted(out, key=lambda f: _ORDER.index(f["kind"]))


def ends(materials: list[dict[str, Any]] | None, now: dict[str, dict[str, Any]]) -> date | None:
    """The first day a licence in the file ends."""
    days = []
    for entry in materials or []:
        credit = now.get(entry.get("sha256") or "", {})
        days.append(_day(credit.get("until") or entry.get("until")))
    return min((d for d in days if d is not None), default=None)


async def _credits(
    session: AsyncSession, item: DeliveryItem, seen: dict[uuid.UUID, dict[str, dict[str, Any]]]
) -> dict[str, dict[str, Any]]:
    if item.project_id is None:
        return {}
    if item.project_id not in seen:
        project = await repo.get_in_org(session, Project, item.org_id, item.project_id)
        gone = project is None or project.deleted_at is not None
        seen[item.project_id] = {} if gone else credits_now(project.document)
    return seen[item.project_id]


async def of_items(
    session: AsyncSession, items: list[DeliveryItem], today: date | None = None
) -> dict[uuid.UUID, list[dict[str, Any]]]:
    today = today or datetime.now(UTC).date()
    seen: dict[uuid.UUID, dict[str, dict[str, Any]]] = {}
    return {i.id: findings(i.materials, today, await _credits(session, i, seen)) for i in items}


async def stopping(
    session: AsyncSession, items: list[DeliveryItem]
) -> list[tuple[DeliveryItem, list[dict[str, Any]]]]:
    """Files that need a reason to be sent. One that is sent on as it was has been asked about."""
    found = await of_items(session, items)
    out = []
    for item in items:
        kinds = ("ended",) if item.carried else ("ended", "unknown")
        if open_ones := [f for f in found[item.id] if f["kind"] in kinds]:
            out.append((item, open_ones))
    return out


def needs_reason(files: list[tuple[DeliveryItem, list[dict[str, Any]]]]) -> AppError:
    return AppError(
        409,
        "open_licences",
        "Some licences are unknown or have ended; give a reason to send the files anyway",
        {
            "items": [
                {
                    "id": str(item.id),
                    "path": item.path,
                    "delivery_id": str(item.delivery_id),
                    "licences": [{**f, "until": str(f["until"] or "") or None} for f in found],
                }
                for item, found in files
            ]
        },
    )


async def remember(session: AsyncSession, items: list[DeliveryItem]) -> None:
    """When a file is sent: the day somebody has to be told about."""
    seen: dict[uuid.UUID, dict[str, dict[str, Any]]] = {}
    for item in items:
        item.licence_until = ends(item.materials, await _credits(session, item, seen))


async def remind(session: AsyncSession, now: datetime) -> None:
    """Tells whoever sent a file, once for each end date, 30 days before a licence in it ends."""
    seen: dict[uuid.UUID, dict[str, dict[str, Any]]] = {}
    due: dict[uuid.UUID, list[DeliveryItem]] = {}
    for item in await delivery_repo.licences_due(session, now.date() + SOON, _AT_ONCE):
        until = ends(item.materials, await _credits(session, item, seen))
        if until != item.licence_until:
            item.licence_until = until  # prolonged since: it comes back in time
            if until is None or until > now.date() + SOON:
                continue
        item.licence_told = until
        due.setdefault(item.delivery_id, []).append(item)
    for delivery_id, items in due.items():
        delivery = await delivery_repo.by_id(session, delivery_id)
        if delivery is None:
            continue
        first = min(i.licence_until for i in items)
        word = "ended" if first < now.date() else "ends"
        names = ", ".join(sorted({i.path.rsplit("/", 1)[-1] or i.name for i in items})[:5])
        await notify(
            session,
            user_ids=[delivery.sent_by or delivery.created_by],
            org_id=delivery.org_id,
            kind="licence.ending",
            title=f"A licence {word} on {first}: {delivery.title}",
            body=f"A licence in these delivered files {word} on {first}: {names}",
            object_type="delivery",
            object_id=delivery.id,
        )

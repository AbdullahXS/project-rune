"""Published status, on request: is the site up, and which links on its live pages lead nowhere.

Links to other sites are asked for only through `app.core.outbound`, which refuses every address
that is not a public https one (ADR-0035).
"""

import asyncio
import contextlib
import json
import uuid
from html.parser import HTMLParser
from typing import Any
from urllib.parse import unquote

import httpx
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core import outbound
from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import SlidingWindowLimiter
from app.repositories import publications as publication_repo
from app.services import access, publication_service, rate_service
from app.storage import Storage

MAX_OUTSIDE = 30
AT_ONCE = 5
SECONDS = 5.0
CHECKS_A_MINUTE = 3
MAX_PROBLEMS = 100


class _Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[str] = []
        self.ids: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        found = dict(attrs)
        if found.get("id"):
            self.ids.add(found["id"] or "")
        if tag == "a" and found.get("href") is not None:
            self.links.append(found["href"] or "")
        if found.get("data-ix"):
            # Checked when it was published.
            with contextlib.suppress(ValueError, TypeError, KeyError):
                self.links += [
                    str(action["href"])
                    for rule in json.loads(found["data-ix"] or "")
                    for action in rule["actions"]
                    if action["do"] == "go"
                ]


async def _ask(url: str) -> str | None:
    """None for a link that works, "" for one that cannot be judged, else what is wrong."""
    try:
        reply = await outbound.request("HEAD", url, seconds=SECONDS, max_response=1)
        if reply.status in (405, 501):
            reply = await outbound.request("GET", url, seconds=SECONDS, max_response=1)
    except outbound.EncodedReply:
        return ""
    except (outbound.BlockedAddress, httpx.HTTPError, TimeoutError, OSError, ValueError):
        return "no_answer"
    if reply.status in (401, 403, 405, 429):
        return ""
    return "error" if reply.status >= 400 else None


async def check(
    session: AsyncSession,
    settings: Settings,
    storage: Storage,
    rate_engine: AsyncEngine,
    limiter: SlidingWindowLimiter,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
) -> dict[str, Any]:
    await access.authorize_publishing(session, user_id, project_id, change=True)
    site = await publication_repo.of_project(session, project_id)
    if site is None or site.live_number is None:
        raise AppError(409, "not_published", "The site is not published")
    if settings.rate_limit_enabled:
        allowed, _, retry = await rate_service.check(
            settings, rate_engine, limiter, f"sitecheck:{site.id}", CHECKS_A_MINUTE
        )
        if not allowed:
            raise AppError(
                429,
                "rate_limited",
                "Try again in a minute",
                {"retry_after": retry},
                headers={"Retry-After": str(retry)},
            )
    version = await publication_repo.version(session, site.id, site.live_number)
    if version is None:
        raise access.not_found("That version is not kept any more")
    files = await publication_repo.files(session, version.id)
    await session.commit()  # no connection is held while other sites answer
    keys = {path: blob.storage_key for blob, path in files}
    pages: dict[str, _Links] = {}
    for path, key in keys.items():
        if path.endswith(".html"):
            parser = _Links()
            parser.feed((await storage.get(key)).decode("utf-8", "replace"))
            parser.close()
            pages[path] = parser

    problems: list[dict[str, str]] = []
    outside: dict[str, list[str]] = {}
    checked: set[str] = set()
    skipped: set[str] = set()
    for page, parser in sorted(pages.items()):
        for link in parser.links:
            bare = link.strip()
            lower = bare.lower()
            if lower.startswith(("mailto:", "tel:")):
                continue
            if lower.startswith("https:"):
                outside.setdefault(bare, []).append(page)
                continue
            if lower.startswith(("http:", "//")):
                skipped.add(bare)
                continue
            target, _, fragment = bare.partition("#")
            target = unquote(target.split("?")[0]).removeprefix("./")
            if not target:
                target = version.home if bare.startswith((".", "?")) else page
            checked.add(f"{target}#{fragment}")
            gone = target not in keys or (
                fragment not in ("", "top")
                and target in pages
                and unquote(fragment) not in pages[target].ids
            )
            if gone:
                problems.append({"page": page, "link": bare, "problem": "missing"})

    gate = asyncio.Semaphore(AT_ONCE)

    async def one(url: str) -> tuple[str, str | None]:
        async with gate:
            return url, await _ask(url)

    asked = list(outside)[:MAX_OUTSIDE]
    skipped.update(list(outside)[MAX_OUTSIDE:])
    for url, found in await asyncio.gather(*(one(u) for u in asked)):
        if found == "":
            skipped.add(url)
            continue
        checked.add(url)
        if found:
            problems += [
                {"page": page, "link": url, "problem": found} for page in set(outside[url])
            ]
    return {
        "up": await publication_service.reachable(settings),
        "checked": len(checked),
        "not_checked": len(skipped),
        "problems": problems[:MAX_PROBLEMS],
    }

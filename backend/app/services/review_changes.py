"""Which earlier comments are on parts that have changed since, and which are not.

A part is an element with everything inside it, compared by what it shows: its words, styles and
motion, with tokens, pictures and components resolved. Nothing here says a comment was acted on.
"""

import asyncio
import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import CommentChange, Review, ReviewComment
from app.repositories import review as review_repo
from app.services import access, changed_objects, review_service, rounds, share_service
from app.services.design_prints import Prints

STORED = 50


def state_of(
    comment: ReviewComment, then: Prints, now: Prints, changes: list[dict[str, Any]]
) -> str:
    if comment.composition_id:
        if comment.composition_id not in now.table("compositions"):
            return "removed"
        return "changed" if changes else "unchanged"
    if not comment.node_id and not comment.page_id:
        return "unplaced"
    old = then.of(comment.node_id, comment.page_id)
    if old is None:
        return "unplaced"  # it named a part its own version did not have
    new = now.of(comment.node_id, comment.page_id)
    if new is None:
        return "removed"
    return "unchanged" if new == old else "changed"


def _place(comment: ReviewComment) -> dict[str, Any]:
    keys = ("page_id", "node_id", "x", "y", "composition_id", "start_ms", "end_ms")
    return {k: getattr(comment, k) for k in keys}


def _label(comment: ReviewComment, then: Prints) -> str:
    if comment.composition_id:
        film = then.table("compositions").get(comment.composition_id) or {}
        return str(film.get("name") or "")
    return then.label(comment.node_id, comment.page_id)


@dataclass(frozen=True)
class Seen:
    """What a client was shown of one round: elements, pages and films."""

    ids: frozenset[str] = frozenset()

    @classmethod
    async def of(cls, session: AsyncSession, review: Review) -> "Seen":
        view = await review_repo.view_of(session, review.id)
        films = {f.composition_id for f, _ in await review_repo.films(session, review.id)}
        if view is None:
            return cls(frozenset(films))
        return cls(frozenset({*view.nodes, *(p["id"] for p in view.pages), *films}))


def _words_for_client(side: Prints, change: dict[str, Any], seen: Seen) -> str:
    """Names of layers are for the team. A client gets the words of a part, or what it is."""
    page = side.table("pages").get(change["page_id"] or "") or {}
    film = side.table("compositions").get(change["composition_id"] or "") or {}
    name = str(film.get("name") or "")
    if change["page_id"] in seen.ids:
        name = str(page.get("name") or "")
    table = film.get("layers") if film else side.table("nodes")
    part = (table or {}).get(change["node_id"] or "")
    if part is None or (not film and change["node_id"] not in seen.ids):
        return name
    props = part.get("props") or {}
    words = next((props[k] for k in ("text", "label") if isinstance(props.get(k), str)), "")
    words = " ".join(words.split())[:60] or str(part.get("type") or "Part").capitalize()
    return f"{words} · {name}" if name else words


def _hidden(side: Prints, film: str, layer: str) -> bool:
    found = ((side.table("compositions").get(film) or {}).get("layers") or {}).get(layer)
    return found is None or bool(found.get("hidden"))


def _for_client(
    changes: list[dict[str, Any]], then: Prints, now: Prints, before: Seen, after: Seen
) -> list[dict[str, Any]]:
    """Only what could be seen. What became visible or hidden is told as new or removed."""
    out = []
    for change in changes:
        film = change["composition_id"]
        what = film or change["node_id"] or change["page_id"]
        was = what in before.ids and change["change"] != "added"
        still = what in after.ids and change["change"] != "removed"
        if film and change["node_id"]:
            was = was and not _hidden(then, film, change["node_id"])
            still = still and not _hidden(now, film, change["node_id"])
        if not was and not still:
            continue
        side, seen = (now, after) if still else (then, before)
        row = {**change, "label": _words_for_client(side, change, seen)}
        if not was:
            row |= {"change": "added", "what": [], "before": ""}
        elif not still:
            row |= {"change": "removed", "what": [], "after": ""}
        out.append(row)
    return out


def _compare(
    asked: list[ReviewComment],
    before: dict[str, Any],
    after: dict[str, Any],
    seen: tuple[Seen, Seen] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """For each comment its state and the changes on what it is about; and all changes. `seen`:
    for a client, who gets to know of nothing else."""
    then, now = Prints(before), Prints(after)
    every = changed_objects.changed(before, after)
    if seen:
        every = _for_client(every, then, now, *seen)
    rows = []
    for comment in asked:
        place = _place(comment)
        own = [c for c in every if changed_objects.belongs(c, place)]
        state = state_of(comment, then, now, own)
        if seen and state == "changed" and not own:
            state = "unchanged"  # nothing they could have seen
        part = _words_for_client(then, place, seen[0]) if seen else _label(comment, then)
        rows.append(
            {
                **place,
                "part": part,
                "state": state,
                "changes": own[: changed_objects.MOST],
            }
        )
    return rows, every


async def _document(session: AsyncSession, review: Review) -> dict[str, Any]:
    return (await review_repo.snapshot(session, review.snapshot_id)).document


async def _earlier(
    session: AsyncSession,
    review: Review,
    asked_in: list[tuple[Review, list[ReviewComment]]],
    *,
    client: bool = False,
) -> dict[str, Any]:
    """Every round is compared with the design this round shows. What belongs to no comment is
    counted from the round before, so nothing changes without being said."""
    after = await _document(session, review)
    shown = await Seen.of(session, review) if client else None
    entries: list[dict[str, Any]] = []
    others: list[dict[str, Any]] = []
    places = [_place(c) for _, asked in asked_in for c in asked]
    for index, (earlier, asked) in enumerate(asked_in):
        if index and not asked:
            continue
        before = await _document(session, earlier)
        seen = (await Seen.of(session, earlier), shown) if shown else None
        await session.commit()  # no connection is held while a large design is compared
        rows, every = await asyncio.to_thread(_compare, asked, before, after, seen)
        await access.set_tenant(session, review.org_id)  # it ended with the commit
        if index == 0:
            others = [c for c in every if not any(changed_objects.belongs(c, p) for p in places)]
        for comment, row in zip(asked, rows, strict=True):
            entries.append(
                {
                    **row,
                    "id": comment.id,
                    "review_id": earlier.id,
                    "round": earlier.round,
                    "body": comment.body,
                    "author_name": comment.author_name,
                    "internal": comment.internal,
                    "resolved": comment.resolved_at is not None,
                }
            )
    return {
        "since": asked_in[0][0].round if asked_in else None,
        "entries": entries,
        "others": others[: changed_objects.MOST],
        "total": len(others),
    }


async def for_team(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, review_id: uuid.UUID
) -> dict[str, Any]:
    ctx = await access.authorize_org(session, user_id, org_id)
    review = await review_service.review_for(session, ctx, review_id)
    asked_in = []
    for earlier in await rounds.earlier(session, review):
        comments = await review_service.visible_comments(
            session, earlier, internal=not ctx.is_guest
        )
        roots = [c for c in comments if c.parent_id is None and c.deleted_at is None]
        asked_in.append((earlier, roots))
    return await _earlier(session, review, asked_in)


async def for_client(session: AsyncSession, token: str, passcode: str | None) -> dict[str, Any]:
    """The client's own comments, in the rounds they were asked in. Never an internal one."""
    share = await access.authorize_share(session, token, passcode)
    me = share_service.asked(share.link)
    asked_in = []
    for earlier in await rounds.earlier(session, share.review, seen_by=me):
        comments = await review_service.visible_comments(session, earlier, internal=False)
        # By who the link was for, not by the address somebody typed on an open link.
        as_me = {
            r.id
            for r in await review_repo.reviewers(session, earlier.id)
            if (r.email or "").lower() == me
        }
        mine = [
            c
            for c in comments
            if c.reviewer_id in as_me and c.parent_id is None and c.deleted_at is None
        ]
        asked_in.append((earlier, mine))
    for review in (share.review, *(earlier for earlier, _ in asked_in)):
        # What they were shown is not known yet, so "not changed" could be untrue.
        if await review_repo.view_of(session, review.id) is None:
            return {"since": None, "entries": [], "others": [], "total": 0}
    return await _earlier(session, share.review, asked_in, client=True)


async def record(
    session: AsyncSession, review: Review, comment: ReviewComment, user_id: uuid.UUID
) -> None:
    """Writes down what is different now, compared with the version the comment is about. A design
    that is too large to compare is no reason not to resolve it."""
    project = await review_repo.project(session, review.project_id)
    if project is None or comment.parent_id is not None:
        return
    before, after, revision = await _document(session, review), project.document, project.revision
    await session.commit()  # as above
    try:
        rows, every = await asyncio.to_thread(_compare, [comment], before, after)
    except AppError:
        rows = None
    await access.set_tenant(session, review.org_id)
    if rows is None:
        return
    own = rows[0]["changes"] if rows[0]["state"] != "unplaced" else every
    await review_repo.put_comment_change(
        session,
        CommentChange(
            org_id=review.org_id,
            comment_id=comment.id,
            from_snapshot_id=review.snapshot_id,
            to_revision=revision,
            objects=own[:STORED],
            total=len(own),
            created_by=user_id,
        ),
    )

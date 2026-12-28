"""Which earlier comments are on parts that have changed since, and which are not.

A part is an element with everything inside it, compared by what it shows: its words, styles and
motion, with tokens, pictures and components resolved. Nothing here says a comment was acted on.
"""

import hashlib
import json
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Review, ReviewComment
from app.repositories import base as repo
from app.repositories import review as review_repo
from app.services import access, review_service

MAX_ROUNDS = 50


class _Part:
    def __init__(self, document: dict[str, Any]) -> None:
        self.doc = document

    def table(self, name: str) -> dict[str, Any]:
        return self.doc.get(name) or {}

    def modes(self, node_id: str) -> dict[str, str]:
        """The modes in force at a node: the nearest choice wins."""
        chosen: dict[str, str] = {}
        seen: set[str] = set()
        while (node := self.table("nodes").get(node_id)) and node_id not in seen:
            seen.add(node_id)
            chosen = {**(node.get("modes") or {}), **chosen}
            node_id = node.get("parentId") or ""
        return chosen

    def dna(self, choice: dict[str, str]) -> dict[str, Any]:
        dna = {k: dict(v) for k, v in self.table("dna").items() if isinstance(v, dict)}
        for group_id, mode_id in sorted(choice.items()):
            for mode in (self.table("modeGroups").get(group_id) or {}).get("modes", []):
                if mode.get("id") != mode_id:
                    continue
                for group, values in (mode.get("values") or {}).items():
                    for key, value in values.items():
                        current = dna.get(group, {}).get(key)
                        if current is None:
                            continue
                        if group == "color":
                            value = {**current, "value": value}
                        elif group == "font":
                            value = self.table("dna").get("font", {}).get(value, current)
                        dna[group][key] = value
        return dna

    def shown(self, value: Any, dna: dict[str, Any], seen: frozenset[str]) -> Any:
        """`value` with every reference replaced by what it points to."""
        if isinstance(value, dict):
            if set(value) == {"token"}:
                group, _, key = str(value["token"]).partition(".")
                token = dna.get(group, {}).get(key)
                if group == "text" and isinstance(token, dict):
                    token = {**token, "font": dna.get("font", {}).get(token.get("font"))}
                return self.shown(token, dna, seen)
            return {k: self.shown(v, dna, seen) for k, v in value.items()}
        if isinstance(value, list):
            return [self.shown(v, dna, seen) for v in value]
        if not isinstance(value, str) or value in seen:
            return value
        asset = self.table("assets").get(value)
        if asset is not None:
            # Renaming a picture does not change what is seen.
            rest = {k: v for k, v in asset.items() if k not in ("id", "name", "credit", "origin")}
            return self.shown(rest, dna, seen | {value})
        component = self.table("components").get(value)
        if component is not None:
            return self.node(component.get("rootId", ""), seen | {value})
        for name in ("compositions", "scenes"):
            if value in self.table(name):
                return self.shown(self.table(name)[value], dna, seen | {value})
        return value

    def node(self, node_id: str, seen: frozenset[str] = frozenset()) -> Any:
        node = self.table("nodes").get(node_id)
        if node is None or node_id in seen:
            return None
        seen = seen | {node_id}
        dna = self.dna(self.modes(node_id))
        own = {k: node.get(k) for k in ("type", "props", "style", "motion")}
        return {
            **self.shown(own, dna, seen),
            "children": [self.node(child, seen) for child in node.get("children") or []],
        }

    def page(self, page_id: str) -> Any:
        page = self.table("pages").get(page_id)
        if page is None:
            return None
        parent = page.get("parent") or {}
        master = self.table("pages").get(parent.get("pageId")) or {}
        dna = self.dna({})
        return [
            self.node(page.get("rootId", "")),
            self.node(master.get("rootId", "")),
            self.shown([page.get("overlay"), parent.get("overrides")], dna, frozenset()),
        ]

    def print_of(self, node_id: str | None, page_id: str | None) -> str | None:
        """None: the part is not in this document."""
        value = self.node(node_id) if node_id else self.page(page_id or "")
        if value is None:
            return None
        body = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        return hashlib.sha256(body.encode()).hexdigest()

    def label(self, node_id: str | None, page_id: str | None) -> str:
        page = str((self.table("pages").get(page_id or "") or {}).get("name") or "")
        node = self.table("nodes").get(node_id or "")
        if node is None:
            return page
        words = (node.get("props") or {}).get("text") or (node.get("props") or {}).get("label")
        name = node.get("name") or (words if isinstance(words, str) else "")
        name = " ".join(str(name or str(node.get("type", "")).capitalize()).split())[:60]
        return f"{name} · {page}" if page else name


def state_of(comment: ReviewComment, then: _Part, now: _Part) -> str:
    if not comment.node_id and not comment.page_id:
        return "unplaced"
    old = then.print_of(comment.node_id, comment.page_id)
    if old is None:
        return "unplaced"  # it named a part its own version did not have
    new = now.print_of(comment.node_id, comment.page_id)
    if new is None:
        return "removed"
    return "unchanged" if new == old else "changed"


async def earlier_comments(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, review_id: uuid.UUID
) -> list[dict[str, Any]]:
    """Comments of the rounds before this one, against the design this round shows."""
    ctx = await access.authorize_org(session, user_id, org_id)
    review = await review_service.review_for(session, ctx, review_id)
    now = _Part((await review_repo.snapshot(session, review.snapshot_id)).document)
    out: list[dict[str, Any]] = []
    previous_id, seen = review.previous_id, {review.id}
    while previous_id and previous_id not in seen and len(seen) <= MAX_ROUNDS:
        seen.add(previous_id)
        earlier = await repo.get_in_org(session, Review, org_id, previous_id)
        if (
            earlier is None
            or earlier.workspace_id != review.workspace_id
            or earlier.project_id != review.project_id
        ):
            break
        previous_id = earlier.previous_id
        comments = await review_service.visible_comments(
            session, earlier, internal=not ctx.is_guest
        )
        asked = [c for c in comments if c.parent_id is None and c.deleted_at is None]
        if not asked:
            continue
        then = _Part((await review_repo.snapshot(session, earlier.snapshot_id)).document)
        for comment in asked:
            out.append(
                {
                    "id": comment.id,
                    "review_id": earlier.id,
                    "round": earlier.round,
                    "body": comment.body,
                    "author_name": comment.author_name,
                    "internal": comment.internal,
                    "resolved": comment.resolved_at is not None,
                    "part": then.label(comment.node_id, comment.page_id),
                    "state": state_of(comment, then, now),
                }
            )
    return out

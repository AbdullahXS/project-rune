"""Prints of the parts of a design: two are the same when they look and move the same, with tokens,
pictures and components replaced by what they stand for."""

import hashlib
import json
from typing import Any

from app.core.errors import AppError

# Values looked at in one design: several times what the largest one holds.
MAX_STEPS = 5_000_000


def print_of(value: Any) -> str:
    body = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(body.encode()).hexdigest()


class Prints:
    """Every element, and everything referred to, is looked at once and stands in for itself by its
    print from then on. Written out in full, a few small components inside each other are endless.
    """

    def __init__(self, document: dict[str, Any]) -> None:
        self.doc = document
        self.prints: dict[Any, str | None] = {}
        self.look: tuple[str, dict[str, Any]] | None = None  # most elements share their modes
        self.steps = 0

    def step(self, count: int = 1) -> None:
        self.steps += count
        if self.steps > MAX_STEPS:
            raise AppError(422, "design_too_large", "This design is too large to compare")

    def table(self, name: str) -> dict[str, Any]:
        return self.doc.get(name) or {}

    def modes(self, node_id: str) -> dict[str, str]:
        """The modes in force at a node: the nearest choice wins."""
        chosen: dict[str, str] = {}
        seen: set[str] = set()
        while (node := self.table("nodes").get(node_id)) and node_id not in seen:
            seen.add(node_id)
            self.step()
            chosen = {**(node.get("modes") or {}), **chosen}
            node_id = node.get("parentId") or ""
        return chosen

    def dna(self, choice: dict[str, str]) -> tuple[str, dict[str, Any]]:
        """The tokens under these modes, after a name for the choice."""
        name = print_of(choice)
        if self.look and self.look[0] == name:
            return self.look
        dna = {k: dict(v) for k, v in self.table("dna").items() if isinstance(v, dict)}
        self.step(sum(map(len, dna.values())))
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
        self.look = (name, dna)
        return self.look

    def shown(self, value: Any, dna: dict[str, Any], modes: str) -> Any:
        """`value` with every reference replaced by what it points to, or by the print of that."""
        self.step()
        if isinstance(value, dict):
            if set(value) == {"token"}:
                group, _, key = str(value["token"]).partition(".")
                token = dna.get(group, {}).get(key)
                if group == "text" and isinstance(token, dict):
                    token = {**token, "font": dna.get("font", {}).get(token.get("font"))}
                return self.shown(token, dna, modes)
            return {k: self.shown(v, dna, modes) for k, v in value.items()}
        if isinstance(value, list):
            return [self.shown(v, dna, modes) for v in value]
        if not isinstance(value, str):
            return value
        if (component := self.table("components").get(value)) is not None:
            return self.node(component.get("rootId", ""))
        for name in ("assets", "compositions", "scenes"):
            found = self.table(name).get(value)
            if found is None:
                continue
            place = (value, modes)
            if place not in self.prints:
                self.prints[place] = value  # met again inside itself, it stays a name
                if name == "assets":
                    # Renaming a picture does not change what is seen.
                    unseen = ("id", "name", "credit", "origin")
                    found = {k: v for k, v in found.items() if k not in unseen}
                self.prints[place] = print_of(self.shown(found, dna, modes))
            return self.prints[place]
        return value

    def node(self, node_id: str) -> str | None:
        """The print of an element with everything inside it."""
        node = self.table("nodes").get(node_id)
        if node is None or node_id in self.prints:
            return self.prints.get(node_id)
        self.prints[node_id] = None  # met again inside itself, it stops there
        modes, dna = self.dna(self.modes(node_id))
        own = {k: node.get(k) for k in ("type", "props", "style", "motion")}
        whole = {
            **self.shown(own, dna, modes),
            "children": [self.node(child) for child in node.get("children") or []],
        }
        self.prints[node_id] = print_of(whole)
        return self.prints[node_id]

    def page(self, page_id: str) -> str | None:
        page = self.table("pages").get(page_id)
        if page is None:
            return None
        parent = page.get("parent") or {}
        master = self.table("pages").get(parent.get("pageId")) or {}
        modes, dna = self.dna({})
        return print_of(
            [
                self.node(page.get("rootId", "")),
                self.node(master.get("rootId", "")),
                self.shown([page.get("overlay"), parent.get("overrides")], dna, modes),
            ]
        )

    def of(self, node_id: str | None, page_id: str | None) -> str | None:
        """None: the part is not in this document."""
        return self.node(node_id) if node_id else self.page(page_id or "")

    def label(self, node_id: str | None, page_id: str | None) -> str:
        page = str((self.table("pages").get(page_id or "") or {}).get("name") or "")
        node = self.table("nodes").get(node_id or "")
        if node is None:
            return page
        words = (node.get("props") or {}).get("text") or (node.get("props") or {}).get("label")
        name = node.get("name") or (words if isinstance(words, str) else "")
        name = " ".join(str(name or str(node.get("type", "")).capitalize()).split())[:60]
        return f"{name} · {page}" if page else name

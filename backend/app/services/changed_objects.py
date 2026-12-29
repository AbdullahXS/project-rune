"""Which objects differ between two versions of a design, and what about them.

An object is one element, one page or one layer of a film, compared by what it shows itself: an
element is not "changed" because something inside it is. Tokens, pictures and components count as
what they stand for, so a new brand colour changes every object that uses it.
"""

from typing import Any

from app.services.design_prints import Prints, print_of

MOST = 200
TEXT = 300

_PLACE = {
    *("position", "top", "right", "bottom", "left", "inset", "zIndex", "order", "transform", "pin"),
    *("margin", "marginTop", "marginRight", "marginBottom", "marginLeft", "alignSelf"),
    *("justifySelf", "gridColumn", "gridRow", "start", "end"),
}
_SIZE = {
    *("width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "aspectRatio"),
    *("fontSize", "padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"),
    *("duration", "size"),
}
_WORDS = {"text", "label"}


def _aspect(key: str) -> str:
    if key in _PLACE:
        return "place"
    if key in _SIZE:
        return "size"
    name = key.lower()
    if "color" in name or "gradient" in name or name in ("fill", "stroke", "opacity"):
        return "colour"
    return "look"


def _split(values: dict[str, Any], out: dict[str, dict[str, Any]], where: str = "") -> None:
    for key, value in values.items():
        out.setdefault(_aspect(key), {})[f"{where}{key}"] = value


class _Objects:
    """Every object of one version: where it is, what it shows, and what it is inside of."""

    def __init__(self, document: dict[str, Any]) -> None:
        self.prints = Prints(document)
        self.found: dict[tuple[str, str], dict[str, Any]] = {}
        for page_id, page in (document.get("pages") or {}).items():
            self._page(page_id, page)
        for comp_id, comp in (document.get("compositions") or {}).items():
            self._film(comp_id, comp)

    def _add(
        self,
        key: tuple[str, str],
        parts: dict[str, Any],
        *,
        words: str = "",
        within: tuple[str, ...] = (),
        children: list[str] | None = None,
        **place: Any,
    ) -> None:
        self.found[key] = {
            "place": place,
            "words": words,
            "within": within,
            "children": children or [],
            # Nothing said and nothing to say are the same.
            "parts": {name: print_of(value) for name, value in parts.items() if value},
        }

    def _page(self, page_id: str, page: dict[str, Any]) -> None:
        modes, dna = self.prints.dna({})
        master = (page.get("parent") or {}).get("overrides")
        self._add(
            ("page", page_id),
            {
                "size": page.get("artboard"),
                "look": self.prints.shown([page.get("overlay"), master], dna, modes),
            },
            page_id=page_id,
        )
        waiting = [(str(page.get("rootId", "")), ())]
        while waiting:
            node_id, within = waiting.pop()
            node = self.prints.table("nodes").get(node_id)
            if node is None or ("node", node_id) in self.found:
                continue
            self._node(page_id, node_id, node, within)
            inside = (*within, node_id)
            waiting += [(child, inside) for child in node.get("children") or []]

    def _node(
        self, page_id: str, node_id: str, node: dict[str, Any], within: tuple[str, ...]
    ) -> None:
        modes, dna = self.prints.dna(self.prints.modes(node_id))
        props = self.prints.shown(node.get("props") or {}, dna, modes)
        style = self.prints.shown(node.get("style") or {}, dna, modes)
        words = next((props[k] for k in ("text", "label") if isinstance(props.get(k), str)), "")
        parts: dict[str, Any] = {
            "words": {k: v for k, v in props.items() if k in _WORDS},
            "content": {k: v for k, v in props.items() if k not in _WORDS},
            "motion": self.prints.shown(node.get("motion"), dna, modes),
        }
        for state, values in style.items():
            if isinstance(values, dict):
                _split(values, parts, f"{state}.")
        # Something put into another group is somewhere else, even if nothing about it says so.
        parts.setdefault("place", {})["in"] = within[-1] if within else page_id
        self._add(
            ("node", node_id),
            parts,
            words=words,
            within=within,
            children=node.get("children"),
            page_id=page_id,
            node_id=node_id,
        )

    def _film(self, comp_id: str, comp: dict[str, Any]) -> None:
        modes, dna = self.prints.dna({})
        self._add(
            ("film", comp_id),
            {
                "size": [comp.get(k) for k in ("width", "height", "duration", "fps")],
                "colour": comp.get("background"),
            },
            composition_id=comp_id,
        )
        for layer_id, layer in (comp.get("layers") or {}).items():
            shown = self.prints.shown(
                {k: v for k, v in layer.items() if k not in ("id", "name", "locked", "props")},
                dna,
                modes,
            )
            props = self.prints.shown(layer.get("props") or {}, dna, modes)
            words = props.get("text") if isinstance(props.get("text"), str) else ""
            parts: dict[str, Any] = {"words": props.get("text"), "content": {}}
            for name, value in props.items():
                if name != "text":
                    aspect = _aspect(name)
                    aspect = "content" if aspect == "look" else aspect
                    parts.setdefault(aspect, {})[f"props.{name}"] = value
            _split(shown, parts)
            self._add(
                ("layer", f"{comp_id}:{layer_id}"),
                parts,
                words=words or "",
                composition_id=comp_id,
                node_id=layer_id,
                start=layer.get("start"),
                end=layer.get("end"),
            )

    def kind(self, key: tuple[str, str]) -> str:
        name, ident = key
        if name == "node":
            return str((self.prints.table("nodes").get(ident) or {}).get("type") or "")
        if name != "layer":
            return name
        comp_id, _, layer_id = ident.partition(":")
        film = self.prints.table("compositions").get(comp_id) or {}
        return str(((film.get("layers") or {}).get(layer_id) or {}).get("type") or "")

    def label(self, key: tuple[str, str]) -> str:
        kind, _ = key
        place = self.found[key]["place"]
        if kind in ("page", "node"):
            return self.prints.label(place.get("node_id"), place["page_id"])
        film = self.prints.table("compositions").get(place["composition_id"]) or {}
        layer = (film.get("layers") or {}).get(place.get("node_id") or "") or {}
        names = [layer.get("name"), film.get("name")]
        return " · ".join(str(n)[:60] for n in names if n)


def _one(
    side: _Objects, key: tuple[str, str], change: str, what: list[str], before: str, after: str
) -> dict[str, Any]:
    place = side.found[key]["place"]
    return {
        "page_id": place.get("page_id"),
        "composition_id": place.get("composition_id"),
        "node_id": place.get("node_id"),
        "start_ms": _ms(place.get("start")),
        "end_ms": _ms(place.get("end")),
        "kind": side.kind(key),
        "label": side.label(key),
        "change": change,
        "what": what,
        "before": before[:TEXT],
        "after": after[:TEXT],
        "within": list(side.found[key]["within"]),
    }


def _ms(seconds: Any) -> int | None:
    return round(seconds * 1000) if isinstance(seconds, int | float) else None


def changed(before: dict[str, Any], after: dict[str, Any]) -> list[dict[str, Any]]:
    """Every object that differs, in the order of the new version; what is gone comes last. Of
    something added or removed with all that is inside it, only the outermost is named."""
    old, new = _Objects(before), _Objects(after)
    out: list[dict[str, Any]] = []
    for key, now in new.found.items():
        then = old.found.get(key)
        if then is None:
            if not _parent_in(now, new, old):
                continue
            out.append(_one(new, key, "added", [], "", now["words"]))
            continue
        names = {**then["parts"], **now["parts"]}
        what = [n for n in names if then["parts"].get(n) != now["parts"].get(n)]
        stayed = set(then["children"]) & set(now["children"])
        if [c for c in then["children"] if c in stayed] != [
            c for c in now["children"] if c in stayed
        ]:
            what.append("order")
        if what:
            words = "words" in what
            out.append(
                _one(
                    new,
                    key,
                    "changed",
                    sorted(what),
                    then["words"] if words else "",
                    now["words"] if words else "",
                )
            )
    for key, then in old.found.items():
        if key not in new.found and _parent_in(then, old, new):
            out.append(_one(old, key, "removed", [], then["words"], ""))
    return out


def _parent_in(found: dict[str, Any], own: _Objects, other: _Objects) -> bool:
    """Is what it is inside of there in the other version too? Otherwise that is named instead."""
    place = found["place"]
    if found["within"]:
        return ("node", found["within"][-1]) in other.found
    if place.get("node_id") is None:
        return True
    if place.get("composition_id"):
        return ("film", place["composition_id"]) in other.found
    return ("page", place["page_id"]) in other.found


def belongs(change: dict[str, Any], comment: dict[str, Any]) -> bool:
    """Is this change on what the comment is about: the element and what is inside it, the page
    when no element was hit, the layers seen at that time of the film?"""
    if comment.get("composition_id"):
        if change["composition_id"] != comment["composition_id"]:
            return False
        start, end = change["start_ms"], change["end_ms"]
        if start is None or end is None:
            return True  # the film itself
        first = comment["start_ms"] or 0
        return start <= (comment["end_ms"] or first) and end > first
    if comment.get("node_id"):
        return comment["node_id"] in (change["node_id"], *change["within"])
    return bool(comment.get("page_id")) and change["page_id"] == comment["page_id"]

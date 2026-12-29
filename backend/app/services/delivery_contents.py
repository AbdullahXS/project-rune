"""What a delivered file contains, worked out here from a stored document, never sent by a browser.

The format is `docs/rune-spec` 03 and `schema/delivery-record.ts`: texts, pictures, colours,
fonts and components, each with a print of its resolved value. Position and size are not content.
"""

import hashlib
import json
import re
from collections.abc import Iterator
from typing import Any

from app.services.delivery_scope import Scope

MAX_CONTENTS = 20_000
_HEX = re.compile(r"^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
_TEXT_KEYS = ("text", "label")
_ASSET_KEYS = ("assetId", "ogImage")


def _print(value: Any) -> str:
    body = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(body.encode()).hexdigest()


def asset_print(sha256: str) -> str:
    """What a picture with these bytes is known by, wherever it was used."""
    return _print(sha256)


def _ref(*parts: str) -> str:
    ref = ":".join(parts)
    return ref if len(ref) <= 64 else f"{ref[:40]}:{_print(ref)[:23]}"


def _walk(value: Any, path: tuple[str, ...] = ()) -> Iterator[tuple[tuple[str, ...], Any]]:
    """Every value with the keys that lead to it, outside in."""
    yield path, value
    if isinstance(value, dict):
        for key, item in value.items():
            yield from _walk(item, (*path, str(key)))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from _walk(item, (*path, str(index)))


class _Collector:
    def __init__(self, document: dict[str, Any]) -> None:
        self.doc = document
        self.found: dict[tuple[str, str], dict[str, Any]] = {}
        self.components: set[str] = set()

    def add(self, kind: str, ref: str, value: Any, label: str, place: dict[str, str], **more: Any):
        entry = self.found.get((kind, ref))
        if entry is None:
            if len(self.found) >= MAX_CONTENTS:
                return
            entry = self.found[(kind, ref)] = {
                "kind": kind,
                "ref": ref,
                "print": _print(value),
                "label": label[:200],
                "text": None,
                "places": [],
                **more,
            }
        if place not in entry["places"] and len(entry["places"]) < 100:
            entry["places"].append(place)

    def asset(self, asset_id: str, place: dict[str, str]) -> None:
        asset = self.doc.get("assets", {}).get(asset_id)
        if not isinstance(asset, dict):
            return
        # The same picture has the same print wherever it is stored.
        value = (asset.get("storage") or {}).get("sha256") or asset
        label = str(asset.get("name") or "Picture")
        self.add("asset", _ref(asset_id), value, label, place)
        if asset.get("kind") == "vector":
            self.values(asset.get("nodes"), _ref(asset_id), place)

    def token(self, path: str, place: dict[str, str]) -> None:
        group, _, key = path.partition(".")
        value = (self.doc.get("dna", {}).get(group) or {}).get(key)
        if value is None:
            return
        if group == "color":
            colour = str(value.get("value", "")) if isinstance(value, dict) else str(value)
            self.add("color", path, value, colour or key, place)
        elif group == "font":
            self.add("font", path, value, str(value.get("family") or key), place)
            if value.get("assetId"):
                self.asset(value["assetId"], place)
        elif group == "text" and isinstance(value, dict) and value.get("font"):
            self.token(f"font.{value['font']}", place)

    def values(self, value: Any, owner: str, place: dict[str, str]) -> None:
        """Token references, files, typed colours and words anywhere inside `value`."""
        for path, item in _walk(value):
            key = path[-1] if path else ""
            if isinstance(item, dict) and set(item) == {"token"}:
                self.token(str(item["token"]), place)
            elif not isinstance(item, str) or not item:
                continue
            elif key in _ASSET_KEYS:
                self.asset(item, place)
            elif _HEX.match(item):
                self.add("color", _ref(owner, *path), item.lower(), item.upper(), place)
            elif key in _TEXT_KEYS:
                self.add("text", _ref(owner, *path), item, item[:200], place, text=item[:10_000])

    def tree(self, node_id: str, page_id: str, seen: set[str]) -> None:
        node = self.doc.get("nodes", {}).get(node_id)
        if not isinstance(node, dict) or node_id in seen:
            return
        seen.add(node_id)
        place = {"pageId": page_id, "nodeId": node_id}
        props = node.get("props") or {}
        self.values(
            {"props": props, "style": node.get("style"), "motion": node.get("motion")},
            node_id,
            place,
        )
        if node.get("type") == "instance":
            self.component(props.get("componentId", ""), page_id, place, seen)
            for override in (props.get("overrides") or {}).values():
                if override.get("componentId"):
                    self.component(override["componentId"], page_id, place, seen)
        for child in node.get("children") or []:
            self.tree(child, page_id, seen)

    def component(
        self, component_id: str, page_id: str, place: dict[str, str], seen: set[str]
    ) -> None:
        component = (self.doc.get("components") or {}).get(component_id)
        if not component:
            return
        parts: list[Any] = []
        queue = [component["rootId"]]
        while queue and len(parts) < 5_000:
            node = self.doc.get("nodes", {}).get(queue.pop(0))
            if node:
                parts.append([node.get("type"), node.get("props"), node.get("style")])
                queue.extend(node.get("children") or [])
        self.add("component", component_id, parts, str(component.get("name") or ""), place)
        self.tree(component["rootId"], page_id, seen)

    def page(self, page_id: str) -> None:
        page = self.doc.get("pages", {}).get(page_id)
        if not page:
            return
        place = {"pageId": page_id}
        self.values({"seo": page.get("seo"), "overlay": page.get("overlay")}, page_id, place)
        parent = page.get("parent") or {}
        if parent.get("pageId") and parent["pageId"] != page_id:
            master = self.doc.get("pages", {}).get(parent["pageId"])
            if master:
                self.tree(master["rootId"], page_id, set())
            self.values(parent.get("overrides"), page_id, place)
        self.tree(page["rootId"], page_id, set())

    def film(self, comp_id: str, seen: set[str]) -> None:
        """A composition with everything it shows: other compositions, 3D scenes, pages."""
        comp = (self.doc.get("compositions") or {}).get(comp_id)
        if not isinstance(comp, dict) or comp_id in seen:
            return
        seen.add(comp_id)
        self.values(comp.get("background"), comp_id, {"compositionId": comp_id})
        for layer_id, layer in (comp.get("layers") or {}).items():
            place = {"compositionId": comp_id, "layerId": layer_id}
            shown = [layer.get("props"), layer.get("effects")]
            self.values(shown, layer_id, place)
            for _, item in _walk(shown):
                if not isinstance(item, str) or item in seen:
                    continue
                if item in (self.doc.get("scenes") or {}):
                    self.scene(item, seen)
                elif item in (self.doc.get("pages") or {}):
                    seen.add(item)
                    self.page(item)
                else:
                    self.film(item, seen)

    def scene(self, scene_id: str, seen: set[str]) -> None:
        if scene_id in seen:
            return
        seen.add(scene_id)
        scene = self.doc["scenes"][scene_id]
        self.values(
            [scene.get("objects"), scene.get("materials"), scene.get("background")], scene_id, {}
        )

    def motion(self) -> None:
        """Compositions and 3D scenes, for files that are made from the whole project."""
        # Pages were looked at already.
        seen = set(self.doc.get("pages") or {})
        for comp_id in self.doc.get("compositions") or {}:
            self.film(comp_id, seen)
        for scene_id in self.doc.get("scenes") or {}:
            self.scene(scene_id, seen)


def contents_of(document: dict[str, Any], of: Scope | str | None = None) -> list[dict[str, Any]]:
    """Of the pages or the film the file was made from, or of the whole project."""
    collector = _Collector(document)
    scope = Scope.read(of)
    if scope.gone(document):
        scope = Scope()
    if scope.film is not None:
        collector.film(scope.film, set())
    elif scope.pages:
        for each in scope.pages:
            collector.page(each)
    else:
        for each in document.get("pageOrder", []):
            collector.page(each)
        collector.values(document.get("meta", {}).get("seo"), "meta", {})
        collector.motion()
    return list(collector.found.values())


def changes(sent: list[dict[str, Any]], now: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """What the file shows that the design no longer does. The same rule as the spec's `changes`."""

    def shown(entry: dict[str, Any]) -> str:
        return entry["text"] if entry["kind"] == "text" else entry["label"]

    current = {(c["kind"], c["ref"]): c for c in now}
    out = []
    for entry in sent:
        other = current.get((entry["kind"], entry["ref"]))
        if other is None or other["print"] != entry["print"]:
            out.append(
                {
                    "kind": entry["kind"],
                    "label": shown(entry)[:200],
                    "from_value": shown(entry)[:200],
                    "to_value": None if other is None else shown(other)[:200],
                }
            )
    return out

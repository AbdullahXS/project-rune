"""The pictures, icons, fonts, models and sounds in a delivered file, with what was recorded
about where each came from. Read from the stored design and the credits kept on its assets.

It states what was recorded. A missing licence stays missing: it is never read as free.
"""

from typing import Any

from app.services.delivery_scope import Scope

MAX_MATERIALS = 5_000
# Website and source exports carry every font of the design system, used or not.
ALL_FONTS = ("website", "react")
_KINDS = {"image": "picture", "vector": "picture", "environment": "picture", "mesh": "model"}
_KINDS |= {"model": "model", "audio": "sound", "video": "video", "font": "font", "look": "look"}


def _line(value: Any, limit: int = 2048) -> str | None:
    """One line: a name with a line break must not read as a second entry."""
    return " ".join(value.split())[:limit] or None if isinstance(value, str) else None


class _Walk:
    """Follows every reference from the given values: assets, tokens, components, compositions."""

    def __init__(self, document: dict[str, Any]) -> None:
        self.doc = document
        self.assets: dict[str, str | None] = {}  # id -> kind when it is not the asset's own
        self.fonts: dict[str, dict[str, Any]] = {}  # token key -> token
        self.seen: set[str] = set()
        self.queue: list[Any] = []

    def table(self, name: str) -> dict[str, Any]:
        return self.doc.get(name) or {}

    def token(self, path: str) -> None:
        group, _, key = path.partition(".")
        value = ((self.doc.get("dna") or {}).get(group) or {}).get(key)
        if value is None:
            return
        if group == "font":
            self.fonts[key] = value
        elif group == "text" and isinstance(value, dict) and value.get("font"):
            self.token(f"font.{value['font']}")
        self.queue.append(value)

    def reference(self, ref: str) -> None:
        if ref in self.seen:
            return
        if ref in self.table("assets"):
            self.seen.add(ref)
            self.assets.setdefault(ref, None)
            self.queue.append(self.table("assets")[ref])
        elif ref in self.table("components"):
            self.seen.add(ref)
            self.node(self.table("components")[ref].get("rootId", ""))
        else:
            for name in ("compositions", "scenes"):
                if ref in self.table(name):
                    self.seen.add(ref)
                    self.queue.append(self.table(name)[ref])

    def node(self, node_id: str) -> None:
        nodes = [node_id]
        while nodes:
            node_id = nodes.pop()
            node = self.table("nodes").get(node_id)
            if not isinstance(node, dict) or node_id in self.seen:
                continue
            self.seen.add(node_id)
            nodes.extend(node.get("children") or [])
            props = node.get("props") or {}
            if node.get("type") == "icon" and props.get("assetId"):
                self.assets[props["assetId"]] = "icon"
            own = [props, node.get("style"), node.get("motion")]
            # Words with no typeface of their own are set in the body font.
            if any(props.get(k) for k in ("text", "label")) and not _names_type(own):
                self.token("font.body")
            self.queue.extend(own)
            for group_id, mode_id in (node.get("modes") or {}).items():
                for mode in (self.table("modeGroups").get(group_id) or {}).get("modes", []):
                    if mode.get("id") == mode_id:
                        for font in ((mode.get("values") or {}).get("font") or {}).values():
                            self.token(f"font.{font}")

    def run(self) -> None:
        while self.queue:
            value = self.queue.pop()
            if isinstance(value, dict):
                if set(value) == {"token"}:
                    self.token(str(value["token"]))
                    continue
                self.queue.extend(value.values())
            elif isinstance(value, list):
                self.queue.extend(value)
            elif isinstance(value, str):
                self.reference(value)


def _names_type(value: Any) -> bool:
    if isinstance(value, dict):
        token = value.get("token")
        if isinstance(token, str) and token.startswith(("font.", "text.")):
            return True
        return any(_names_type(v) for v in value.values())
    return isinstance(value, list) and any(_names_type(v) for v in value)


def _entry(kind: str, name: str, asset: dict[str, Any] | None, source: str | None = None):
    asset = asset or {}
    credit = asset.get("credit") or {}
    return {
        "kind": kind,
        "name": _line(name, 200) or "Unnamed",
        "source": _line(credit.get("sourceUrl")) or source,
        "author": _line(credit.get("author"), 200),
        "licence": _line(credit.get("license"), 200),
        "date": _line(credit.get("retrieved"), 10),
        "sha256": (asset.get("storage") or {}).get("sha256"),
        "origin": _line(asset.get("origin"), 20),
        "until": _line(credit.get("until"), 10),
    }


def materials_of(
    document: dict[str, Any], of: Scope | str | None = None, export: str | None = None
) -> list[dict[str, Any]]:
    """Of the pages or the film the file was made from, or of the whole project."""
    walk = _Walk(document)
    pages = walk.table("pages")
    scope = Scope.read(of)
    if scope.gone(document):
        scope = Scope()
    everything = scope == Scope()
    if scope.film is not None:
        walk.reference(scope.film)
    for each in document.get("pageOrder", []) if everything else scope.pages:
        page = pages.get(each) or {}
        parent = page.get("parent") or {}
        master = pages.get(parent.get("pageId")) or {}
        for root in (master.get("rootId"), page.get("rootId")):
            if root:
                walk.node(root)
        walk.queue.extend([page.get("seo"), page.get("overlay"), parent.get("overrides")])
    if everything:
        walk.queue.extend([(document.get("meta") or {}).get("seo"), walk.table("compositions")])
        walk.queue.append(walk.table("scenes"))
    if export in ALL_FONTS:
        for key in (document.get("dna") or {}).get("font") or {}:
            walk.token(f"font.{key}")
    walk.run()

    out = []
    files = set()  # assets already listed as a font
    for token in walk.fonts.values():
        asset = walk.table("assets").get(token.get("assetId") or "")
        if asset:
            files.add(token["assetId"])
        source = {"google": "Google Fonts", "system": "Installed font"}.get(token.get("source"))
        out.append(_entry("font", token.get("family") or "Font", asset, source))
    for asset_id, kind in walk.assets.items():
        asset = walk.table("assets").get(asset_id)
        if asset is None or asset_id in files:
            continue
        kind = kind or _KINDS.get(asset.get("kind"), "picture")
        out.append(_entry(kind, asset.get("name") or "", asset))
    unique = {tuple(e.values()): e for e in out}
    ordered = sorted(unique.values(), key=lambda e: (e["kind"], e["name"].casefold()))
    return ordered[:MAX_MATERIALS]


def material_line(entry: dict[str, Any]) -> str:
    """One line of manifest.txt."""
    parts = [f"{entry['kind']}: {entry['name']}"]
    if entry["author"]:
        parts.append(f"by {entry['author']}")
    parts.append(f"licence: {entry['licence'] or 'unknown'}")
    if entry.get("until"):
        parts.append(f"until {entry['until']}")
    parts.append(f"source: {entry['source'] or 'unknown'}")
    if entry["date"]:
        parts.append(f"retrieved {entry['date']}")
    if entry["sha256"]:
        parts.append(f"sha256 {entry['sha256']}")
    return "; ".join(parts)

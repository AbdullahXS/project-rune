"""The public contract: the /v1 part of the schema, and what counts as breaking it."""

from typing import Any

API_VERSION = "1"
METHODS = ("get", "post", "put", "patch", "delete")


def _refs(node: Any, found: set[str]) -> None:
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str):
            found.add(ref.rsplit("/", 1)[1])
        for value in node.values():
            _refs(value, found)
    elif isinstance(node, list):
        for value in node:
            _refs(value, found)


def public_schema(full: dict[str, Any]) -> dict[str, Any]:
    paths = {p: item for p, item in full["paths"].items() if p.startswith("/v1/")}
    everything = full["components"]["schemas"]
    wanted: set[str] = set()
    _refs(paths, wanted)
    while True:
        more: set[str] = set()
        for name in wanted:
            _refs(everything[name], more)
        if more <= wanted:
            break
        wanted |= more
    return {
        "openapi": full["openapi"],
        "info": {"title": "Rune public API", "version": API_VERSION},
        "paths": paths,
        "components": {
            "schemas": {name: everything[name] for name in sorted(wanted)},
            "securitySchemes": {"bearer": {"type": "http", "scheme": "bearer"}},
        },
        "security": [{"bearer": []}],
    }


def _resolve(doc: dict, node: dict) -> dict:
    while "$ref" in node:
        node = doc["components"]["schemas"][node["$ref"].rsplit("/", 1)[1]]
    return node


def _shape(doc: dict, node: dict) -> tuple[set[str], dict]:
    """(possible JSON types, the one non-null branch to look into)."""
    node = _resolve(doc, node)
    branches = [_resolve(doc, b) for b in node.get("anyOf", [node])]
    types = {b.get("type", "any") for b in branches}
    real = [b for b in branches if b.get("type") != "null"]
    return types, real[0] if real else node


def _compare(
    old: dict, new: dict, a: dict, b: dict, sent: bool, where: str, out: list[str], seen: set
) -> None:
    """`sent`: the schema describes what callers send (else what they receive)."""
    key = (a.get("$ref"), b.get("$ref"), sent)
    if key[0]:
        if key in seen:
            return
        seen.add(key)
    old_types, x = _shape(old, a)
    new_types, y = _shape(new, b)
    # Callers may keep sending what they sent, and must not receive something new.
    changed = old_types - new_types if sent else new_types - old_types
    if changed and "any" not in (new_types if sent else old_types):
        out.append(f"{where}: type changed ({sorted(old_types)} to {sorted(new_types)})")
        return
    if sent and "enum" in y and set(x.get("enum", [])) - set(y["enum"]):
        out.append(f"{where}: a value is no longer accepted")
    if sent and "enum" in y and "enum" not in x:
        out.append(f"{where}: now restricted to a list of values")
    old_props, new_props = x.get("properties", {}), y.get("properties", {})
    for name, prop in old_props.items():
        if name not in new_props:
            out.append(f"{where}.{name}: removed")
        else:
            _compare(old, new, prop, new_props[name], sent, f"{where}.{name}", out, seen)
    required_before, required_now = set(x.get("required", [])), set(y.get("required", []))
    for name in sorted(required_now - required_before if sent else required_before - required_now):
        out.append(f"{where}.{name}: " + ("now required" if sent else "may now be missing"))
    if "items" in x and "items" in y:
        _compare(old, new, x["items"], y["items"], sent, f"{where}[]", out, seen)


def breaking_changes(old: dict[str, Any], new: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for path, item in old["paths"].items():
        for method in METHODS:
            if method not in item:
                continue
            name = f"{method.upper()} {path}"
            op, now = item[method], new["paths"].get(path, {}).get(method)
            if now is None:
                out.append(f"{name}: removed")
                continue
            before = {(p["in"], p["name"]): p for p in op.get("parameters", [])}
            after = {(p["in"], p["name"]): p for p in now.get("parameters", [])}
            for key, param in before.items():
                if key not in after:
                    out.append(f"{name}: parameter {key[1]} removed")
                else:
                    _compare(
                        old, new, param["schema"], after[key]["schema"], True,
                        f"{name} {key[1]}", out, set(),
                    )  # fmt: skip
            for key, param in after.items():
                was = before.get(key, {}).get("required", False)
                if param.get("required") and not was:
                    out.append(f"{name}: parameter {key[1]} is now required")
            for media, body in op.get("requestBody", {}).get("content", {}).items():
                offered = now.get("requestBody", {}).get("content", {}).get(media)
                if offered is None:
                    out.append(f"{name}: no longer accepts {media}")
                else:
                    _compare(old, new, body["schema"], offered["schema"], True, name, out, set())
            for status, response in op["responses"].items():
                if not status.startswith("2"):
                    continue
                if status not in now["responses"]:
                    out.append(f"{name}: no longer answers {status}")
                    continue
                for media, body in response.get("content", {}).items():
                    given = now["responses"][status].get("content", {}).get(media)
                    if given is None:
                        out.append(f"{name}: no longer returns {media}")
                    else:
                        _compare(
                            old, new, body.get("schema", {}), given.get("schema", {}), False,
                            f"{name} {status}", out, set(),
                        )  # fmt: skip
    return out

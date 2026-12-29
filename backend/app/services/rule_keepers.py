"""Rules on objects that only some roles may change: the same check as `rule-keepers.ts` in
@rune/document, against the stored project, because a client can send anything."""

from typing import Any

from app.core.errors import AppError
from app.services.access import ROLE_RANK

_WHO = {
    "creator": "Only members of the organisation",
    "manager": "Only managers and above",
    "admin": "Only admins and owners",
    "owner": "Only owners",
}


def _refused(least: str) -> AppError:
    return AppError(403, "rules_kept", f"{_WHO[least]} can change rules here.")


def ensure_rules_kept(before: dict[str, Any], after: dict[str, Any], role: str) -> None:
    """Both documents are valid. Whether a design keeps to its rules is checked while editing."""
    least = before["settings"].get("rulesBy")
    now = after["settings"].get("rulesBy")
    rank = ROLE_RANK[role]
    if now is not None and now != least and rank < ROLE_RANK[now]:
        raise _refused(now)
    if least is None or rank >= ROLE_RANK[least]:
        return
    nodes = after["nodes"]
    if now != least or any(
        node.get("rules") and nodes.get(node_id, {}).get("rules") != node["rules"]
        for node_id, node in before["nodes"].items()
    ):
        raise _refused(least)

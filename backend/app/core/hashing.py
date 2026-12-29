import hashlib
import json
from typing import Any


def content_hash(document: dict[str, Any]) -> str:
    """Identity of what was reviewed: the document minus its save timestamp."""
    meta = {k: v for k, v in (document.get("meta") or {}).items() if k != "updatedAt"}
    body = json.dumps(
        {**document, "meta": meta}, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )
    return hashlib.sha256(body.encode()).hexdigest()

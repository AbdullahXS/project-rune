"""Structured security log. Ids only: no addresses, tokens, passwords or content."""

import uuid

from app.core.logging import get_logger


def security_event(kind: str, **ids: uuid.UUID | str | int | None) -> None:
    get_logger().info("security", type=kind, **{k: str(v) for k, v in ids.items() if v is not None})

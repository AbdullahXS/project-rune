"""Keyset cursors over (timestamp desc, id desc)."""

import base64
import uuid
from datetime import datetime
from typing import Any

from app.core.errors import AppError


def encode_cursor(moment: datetime, row_id: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(f"{moment.isoformat()}|{row_id}".encode()).decode()


def decode_cursor(cursor: str | None) -> tuple[datetime, uuid.UUID] | None:
    if not cursor:
        return None
    try:
        ts, pid = base64.urlsafe_b64decode(cursor.encode()).decode().split("|")
        return datetime.fromisoformat(ts), uuid.UUID(pid)
    except (ValueError, UnicodeDecodeError) as exc:
        raise AppError(400, "bad_cursor", "Invalid pagination cursor") from exc


def page(rows: list[Any], limit: int, field: str = "created_at") -> tuple[list[Any], str | None]:
    """`rows` must have been fetched with limit + 1."""
    if len(rows) <= limit:
        return rows, None
    rows = rows[:limit]
    return rows, encode_cursor(getattr(rows[-1], field), rows[-1].id)

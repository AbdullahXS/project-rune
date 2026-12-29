"""Until when something deleted can be brought back."""

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession


def deletion(session: AsyncSession, now: datetime) -> dict[str, Any]:
    """The values of a row that is deleted now. The day it goes is fixed here and once: the job
    looks at nothing else. Without a limit (DELETED_KEEP_DAYS=0) it stays empty: kept for ever."""
    settings = session.info.get("settings")
    days = settings.deleted_keep_days if settings else 0
    return {"deleted_at": now, "erase_after": now + timedelta(days=days) if days else None}


BROUGHT_BACK = {"deleted_at": None, "erase_after": None}

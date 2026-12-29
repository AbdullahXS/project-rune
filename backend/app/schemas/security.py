import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.schemas.org import FromRow


class SecurityEntry(FromRow):
    id: uuid.UUID
    kind: str
    actor_id: uuid.UUID | None
    actor_name: str | None = None
    object_type: str
    object_id: uuid.UUID | None
    object_name: str | None = None  # people only
    meta: dict[str, Any]
    created_at: datetime


class SecurityPage(BaseModel):
    items: list[SecurityEntry]
    next_cursor: str | None = None


class SignInOut(FromRow):
    id: uuid.UUID
    ok: bool
    method: str  # password | code | sso | register
    user_agent: str | None
    network: str  # the beginning of the address only
    created_at: datetime

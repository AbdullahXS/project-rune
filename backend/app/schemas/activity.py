import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.schemas.org import FromRow


class ActivityOut(FromRow):
    id: uuid.UUID
    actor_id: uuid.UUID | None
    actor_name: str | None = None
    verb: str
    object_type: str
    object_id: uuid.UUID
    workspace_id: uuid.UUID | None
    meta: dict[str, Any]
    created_at: datetime


class ActivityPage(BaseModel):
    items: list[ActivityOut]
    next_cursor: str | None = None


class NotificationOut(FromRow):
    id: uuid.UUID
    org_id: uuid.UUID | None
    kind: str
    title: str
    body: str
    object_type: str | None
    object_id: uuid.UUID | None
    read_at: datetime | None
    created_at: datetime


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    next_cursor: str | None = None


class Capabilities(BaseModel):
    email: bool  # real delivery is configured
    billing: bool
    storage: str
    max_upload_bytes: int
    # A publishing address is configured (ADR-0029).
    publishing: bool
    app_url: str  # where people open the app; links made in the Windows app need it

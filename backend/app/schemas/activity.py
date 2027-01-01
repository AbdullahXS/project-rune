import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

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


class Legal(BaseModel):
    """Where to read and ask. Empty: whoever runs this server has not said."""

    privacy: str
    terms: str
    contact: str  # an address of a page, or of a mailbox


class Capabilities(BaseModel):
    email: bool  # real delivery is configured
    billing: bool
    storage: str
    max_upload_bytes: int
    deleted_keep_days: int  # 0: deleted things are kept until somebody erases them
    # A publishing address is configured (ADR-0029).
    publishing: bool
    # Who may make an account here; with "domains" the listed ones only.
    sign_ups: Literal["open", "invited", "domains"]
    sign_up_domains: list[str]
    legal: Legal
    app_url: str  # where people open the app; links made in the Windows app need it
    # What a browser needs to show notices while Rune is closed; null: this server sends none.
    push_key: str | None


class PushKeys(BaseModel):
    p256dh: str = Field(max_length=120)
    auth: str = Field(max_length=40)


class PushEndpointIn(BaseModel):
    endpoint: str = Field(max_length=2000)


class PushBrowserIn(PushEndpointIn):
    """What the browser's own `PushSubscription.toJSON()` gives."""

    keys: PushKeys

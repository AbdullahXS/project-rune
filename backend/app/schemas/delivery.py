import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.schemas.org import FromRow, Name, Patch
from app.schemas.review import IssuedLink
from app.services.naming import check_pattern


def _pattern(value: str | None) -> str | None:
    return None if value is None else check_pattern(value)


class DeliveryCreate(BaseModel):
    workspace_id: uuid.UUID
    title: Name
    message: str = Field(default="", max_length=5000)
    job_id: uuid.UUID | None = None
    preset_id: uuid.UUID | None = None  # a naming preset
    naming_pattern: str | None = Field(default=None, min_length=1, max_length=200)
    folder_pattern: str | None = Field(default=None, max_length=200)

    _patterns = field_validator("naming_pattern", "folder_pattern")(_pattern)


class DeliveryUpdate(Patch):
    title: Name | None = None
    message: str | None = Field(default=None, max_length=5000)
    naming_pattern: str | None = Field(default=None, min_length=1, max_length=200)
    folder_pattern: str | None = Field(default=None, max_length=200)

    _patterns = field_validator("naming_pattern", "folder_pattern")(_pattern)


class ItemMeta(BaseModel):
    """Non-file fields of the multipart upload."""

    name: str = Field(default="", max_length=120)
    project_id: uuid.UUID | None = None
    review_id: uuid.UUID | None = None  # the approval this file claims
    width: int | None = Field(default=None, ge=1, le=100_000)
    height: int | None = Field(default=None, ge=1, le=100_000)


class ItemOut(BaseModel):
    id: uuid.UUID
    name: str
    original_name: str
    format: str
    width: int | None
    height: int | None
    bytes: int
    sha256: str
    project_id: uuid.UUID | None
    review_id: uuid.UUID | None
    path: str
    approval_status: str | None  # frozen at send; computed live before that


class EventOut(FromRow):
    kind: str
    link_id: uuid.UUID | None
    user_id: uuid.UUID | None
    actor_name: str
    actor_email: str
    item_id: uuid.UUID | None
    created_at: datetime


class DeliveryOut(FromRow):
    id: uuid.UUID
    workspace_id: uuid.UUID
    job_id: uuid.UUID | None
    title: str
    message: str
    status: Literal["draft", "ready", "sent"]
    naming_pattern: str
    folder_pattern: str
    sent_at: datetime | None
    override_reason: str
    created_by: uuid.UUID
    created_at: datetime


class DeliveryDetail(DeliveryOut):
    items: list[ItemOut]
    events: list[EventOut]
    archive_ready: bool
    manifest: dict[str, Any] | None


class DeliveryPage(BaseModel):
    items: list[DeliveryOut]
    next_cursor: str | None = None


class Recipient(BaseModel):
    name: str = Field(default="", max_length=200)
    email: EmailStr


class SendIn(BaseModel):
    recipients: list[Recipient] = Field(default_factory=list, max_length=20)
    override_reason: str = Field(default="", max_length=1000)
    link_expires_in_days: int = Field(default=30, ge=1, le=365)


class SentOut(DeliveryOut):
    links: list[IssuedLink]

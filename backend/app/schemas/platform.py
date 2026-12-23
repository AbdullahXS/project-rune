"""Management of API keys, webhooks and extensions (signed-in admins)."""

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.extension import Manifest
from app.schemas.org import FromRow, Name, Patch


class ApiKeyCreate(BaseModel):
    name: Name
    scopes: list[str] = Field(min_length=1, max_length=30)
    workspace_ids: list[uuid.UUID] | None = Field(default=None, min_length=1, max_length=100)
    expires_in_days: int | None = Field(default=None, ge=1, le=730)


class ApiKeyOut(FromRow):
    id: uuid.UUID
    name: str
    prefix: str
    scopes: list[str]
    workspace_ids: list[uuid.UUID] | None
    created_by: uuid.UUID
    created_at: datetime
    expires_at: datetime | None
    last_used_at: datetime | None
    revoked_at: datetime | None


class ApiKeyCreated(ApiKeyOut):
    token: str  # shown once


class ScopeOut(BaseModel):
    name: str
    description: str


class WebhookCreate(BaseModel):
    url: str = Field(min_length=1, max_length=2000)
    events: list[str] = Field(min_length=1, max_length=50)
    description: str = Field(default="", max_length=500)


class WebhookUpdate(Patch):
    url: str | None = Field(default=None, min_length=1, max_length=2000)
    events: list[str] | None = Field(default=None, min_length=1, max_length=50)
    description: str | None = Field(default=None, max_length=500)
    active: bool | None = None


class WebhookOut(FromRow):
    id: uuid.UUID
    url: str
    description: str
    events: list[str]
    active: bool
    failures: int
    disabled_reason: str
    created_at: datetime


class WebhookCreated(WebhookOut):
    secret: str  # shown once


class WebhookDeliveryOut(FromRow):
    id: uuid.UUID
    event: str
    payload: dict[str, Any]
    status: str
    attempts: int
    response_status: int | None
    response_excerpt: str
    error: str
    created_at: datetime
    delivered_at: datetime | None


class WebhookDeliveryPage(BaseModel):
    items: list[WebhookDeliveryOut]
    next_cursor: str | None = None


class EventOut(BaseModel):
    name: str
    description: str


class CatalogueEntry(BaseModel):
    manifest: Manifest
    sha256: str
    compatible: bool
    installed_version: str | None


class ExtensionOut(BaseModel):
    id: uuid.UUID
    extension_id: str
    version: str
    permissions: list[str]
    enabled: bool
    available: bool
    update: str | None
    manifest: Manifest | None
    config: dict[str, Any]
    secrets_set: list[str]


class Consent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    accepted_permissions: list[str] = Field(default_factory=list, max_length=30)


class InstallIn(Consent):
    extension_id: str = Field(max_length=100)


class ExtensionTokenOut(BaseModel):
    token: str
    expires_at: datetime
    permissions: list[str]
    config: dict[str, Any]


class PackageOut(BaseModel):
    html: str  # load as the srcdoc of a frame with sandbox="allow-scripts" only
    sha256: str

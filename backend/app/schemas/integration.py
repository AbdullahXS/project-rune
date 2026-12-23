"""Integration settings. Secrets are write-only: they are never returned."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ChatKind = Literal["slack", "teams", "discord"]
Kind = Literal["slack", "teams", "discord", "s3_export", "oidc"]


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = True


class ChatIn(_In):
    url: str | None = Field(default=None, max_length=2000)  # omit to keep the stored one
    events: list[str] = Field(min_length=1, max_length=50)


class S3In(_In):
    endpoint: str = Field(max_length=500)
    region: str = Field(default="auto", min_length=1, max_length=60)
    bucket: str = Field(pattern=r"^[a-z0-9][a-z0-9.-]{1,62}$")
    prefix: str = Field(default="", max_length=200, pattern=r"^([A-Za-z0-9_-]+/)*$")
    access_key_id: str = Field(min_length=1, max_length=200)
    secret_access_key: str | None = Field(default=None, min_length=1, max_length=500)


class OidcIn(_In):
    issuer: str = Field(max_length=500)
    client_id: str = Field(min_length=1, max_length=300)
    client_secret: str | None = Field(default=None, min_length=1, max_length=1000)
    domains: list[str] = Field(min_length=1, max_length=20)
    # Role for people who sign in without an invitation; null: invitation required.
    default_role: Literal["viewer", "creator"] | None = None


class IntegrationOut(BaseModel):
    kind: Kind
    configured: bool
    enabled: bool
    config: dict[str, Any]
    events: list[str]
    last_success_at: datetime | None
    last_error: str


class TestOut(BaseModel):
    ok: bool
    error: str


class UrlOut(BaseModel):
    url: str

"""API keys, webhooks, integrations, single sign-on and installed extensions."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, DateTime, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_col, uuid_pk
from app.models.organisation import org_fk
from app.models.production import moment, ref, stamp, text_field


def json_field(empty: str = "{}") -> Mapped[Any]:
    return mapped_column(JSONB, default=list if empty == "[]" else dict, server_default=empty)


class ApiKey(Base):
    __tablename__ = "api_keys"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    name: Mapped[str] = mapped_column(String(200))
    prefix: Mapped[str] = mapped_column(String(16))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    scopes: Mapped[list[str]] = json_field("[]")
    workspace_ids: Mapped[list[str] | None] = mapped_column(JSONB(none_as_null=True))
    creator_role: Mapped[str] = mapped_column(String(20))
    created_by: Mapped[uuid.UUID] = ref("users")
    expires_at: Mapped[datetime | None] = stamp()
    last_used_at: Mapped[datetime | None] = stamp()
    revoked_at: Mapped[datetime | None] = stamp()


class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"
    __table_args__ = (
        UniqueConstraint("org_id", "principal_id", "key", name="uq_idempotency_keys_key"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    principal_id: Mapped[uuid.UUID]
    key: Mapped[str] = mapped_column(String(200))
    request_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[int | None]
    response: Mapped[Any] = mapped_column(JSONB(none_as_null=True), nullable=True)


class WebhookEndpoint(Base):
    __tablename__ = "webhook_endpoints"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    url: Mapped[str] = mapped_column(String(2000))
    description: Mapped[str] = text_field(default="")
    events: Mapped[list[str]] = json_field("[]")
    secret: Mapped[str] = mapped_column(Text)  # encrypted: it has to be usable for signing
    previous_secret: Mapped[str | None] = mapped_column(Text)
    previous_expires_at: Mapped[datetime | None] = stamp()
    active: Mapped[bool] = mapped_column(default=True, server_default="true")
    failures: Mapped[int] = mapped_column(default=0, server_default="0")
    disabled_reason: Mapped[str] = text_field(default="")
    created_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")


class WebhookDelivery(Base):
    __tablename__ = "webhook_deliveries"
    __table_args__ = (Index("ix_webhook_deliveries_endpoint", "endpoint_id", "created_at"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    endpoint_id: Mapped[uuid.UUID] = ref("webhook_endpoints")
    event: Mapped[str] = mapped_column(String(60))
    payload: Mapped[dict[str, Any]] = json_field()
    status: Mapped[str] = mapped_column(String(20), default="pending", server_default="pending")
    attempts: Mapped[int] = mapped_column(default=0, server_default="0")
    response_status: Mapped[int | None]
    response_excerpt: Mapped[str] = text_field(default="")
    error: Mapped[str] = text_field(default="")
    delivered_at: Mapped[datetime | None] = stamp()


class Integration(Base):
    __tablename__ = "integrations"
    __table_args__ = (UniqueConstraint("org_id", "kind", name="uq_integrations_org_kind"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    kind: Mapped[str] = mapped_column(String(20))
    config: Mapped[dict[str, Any]] = json_field()
    secret: Mapped[str | None] = mapped_column(Text)
    events: Mapped[list[str]] = json_field("[]")
    enabled: Mapped[bool] = mapped_column(default=True, server_default="true")
    last_success_at: Mapped[datetime | None] = stamp()
    last_error: Mapped[str] = text_field(default="")
    created_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    updated_at: Mapped[datetime] = moment()


class SsoIdentity(Base):
    __tablename__ = "sso_identities"
    __table_args__ = (
        UniqueConstraint("org_id", "issuer", "subject", name="uq_sso_identities_subject"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    issuer: Mapped[str] = mapped_column(String(500))
    subject: Mapped[str] = mapped_column(String(255))
    user_id: Mapped[uuid.UUID] = ref("users")


class OidcState(Base):
    __tablename__ = "oidc_states"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    state_hash: Mapped[str] = mapped_column(String(64), unique=True)
    nonce: Mapped[str] = mapped_column(String(64))
    verifier: Mapped[str] = mapped_column(Text)
    link_user_id: Mapped[uuid.UUID | None] = ref("users")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ExtensionInstall(Base):
    __tablename__ = "extension_installs"
    __table_args__ = (
        UniqueConstraint("org_id", "extension_id", name="uq_extension_installs_extension"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    extension_id: Mapped[str] = mapped_column(String(100))
    version: Mapped[str] = mapped_column(String(40))
    permissions: Mapped[list[str]] = json_field("[]")
    enabled: Mapped[bool] = mapped_column(default=True, server_default="true")
    config: Mapped[dict[str, Any]] = json_field()
    secrets: Mapped[str | None] = mapped_column(Text)
    installed_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    updated_at: Mapped[datetime] = moment()


class Subscription(Base):
    __tablename__ = "subscriptions"
    __table_args__ = (UniqueConstraint("org_id", name="uq_subscriptions_org"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    created_at: Mapped[datetime] = created_at_col()
    plan: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(30))
    customer_id: Mapped[str] = text_field(default="")
    subscription_id: Mapped[str] = text_field(default="")
    current_period_end: Mapped[datetime | None] = stamp()
    grace_until: Mapped[datetime | None] = stamp()
    last_event_at: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    updated_at: Mapped[datetime] = moment()


class BillingEvent(Base):
    __tablename__ = "billing_events"

    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    created_at: Mapped[datetime] = created_at_col()


class RateWindow(Base):
    __tablename__ = "rate_windows"
    __table_args__ = ({"prefixes": ["UNLOGGED"]},)

    key: Mapped[str] = mapped_column(String(200), primary_key=True)
    window_start: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    hits: Mapped[int]

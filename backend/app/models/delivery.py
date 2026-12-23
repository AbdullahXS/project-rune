"""Deliveries: what was sent to a client, and what happened to it."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_col, uuid_pk
from app.models.organisation import org_fk
from app.models.production import moment, ref, stamp, text_field


class Delivery(Base):
    __tablename__ = "deliveries"
    __table_args__ = (Index("ix_deliveries_org_created", "org_id", "created_at", "id"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    workspace_id: Mapped[uuid.UUID] = ref("workspaces")
    job_id: Mapped[uuid.UUID | None] = ref("jobs", "SET NULL")
    title: Mapped[str] = text_field(200)
    message: Mapped[str] = text_field(default="")
    status: Mapped[str] = text_field(8, "draft")
    naming_pattern: Mapped[str] = text_field(200)
    folder_pattern: Mapped[str] = text_field(200, "")
    archive_blob_id: Mapped[uuid.UUID | None] = ref("blobs", "RESTRICT")
    manifest: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    sent_at: Mapped[datetime | None] = stamp()
    sent_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    override_reason: Mapped[str] = text_field(default="")
    created_by: Mapped[uuid.UUID] = ref("users")
    created_at: Mapped[datetime] = created_at_col()


class DeliveryItem(Base):
    __tablename__ = "delivery_items"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    delivery_id: Mapped[uuid.UUID] = ref("deliveries", index=True)
    blob_id: Mapped[uuid.UUID] = ref("blobs", "RESTRICT")
    original_name: Mapped[str] = text_field(200)
    name: Mapped[str] = text_field(120)
    format: Mapped[str] = text_field(12)
    width: Mapped[int | None]
    height: Mapped[int | None]
    project_id: Mapped[uuid.UUID | None] = ref("projects", "SET NULL")
    review_id: Mapped[uuid.UUID | None] = ref("reviews", "SET NULL")
    source_hash: Mapped[str | None] = mapped_column(String(64))
    path: Mapped[str] = text_field(600, "")
    approval_status: Mapped[str | None] = mapped_column(String(20))
    created_at: Mapped[datetime] = moment(clock=True)


class DeliveryEvent(Base):
    __tablename__ = "delivery_events"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    delivery_id: Mapped[uuid.UUID] = ref("deliveries", index=True)
    kind: Mapped[str] = text_field(12)  # sent | downloaded | received | override
    link_id: Mapped[uuid.UUID | None]
    user_id: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    actor_name: Mapped[str] = text_field(200, "")
    actor_email: Mapped[str] = text_field(320, "")
    item_id: Mapped[uuid.UUID | None] = ref("delivery_items")
    created_at: Mapped[datetime] = moment(clock=True)

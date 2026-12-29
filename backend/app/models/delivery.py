"""Deliveries: what was sent to a client, and what happened to it."""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import Index, String, Text, false, text, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_col, uuid_pk
from app.models.organisation import org_fk
from app.models.production import moment, ref, stamp, text_field, uuid_list


class Delivery(Base):
    __tablename__ = "deliveries"
    __table_args__ = (
        Index("ix_deliveries_org_created", "org_id", "created_at", "id"),
        Index("ix_deliveries_replaces_id", "replaces_id"),
        Index("ix_deliveries_org_sent", "org_id", "sent_at"),
    )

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
    # The sent delivery this one is a newer version of.
    replaces_id: Mapped[uuid.UUID | None] = ref("deliveries", "SET NULL")
    # Whether links to that earlier version tell of this one and open it.
    old_links: Mapped[bool] = mapped_column(default=True, server_default=true())
    # Files of that earlier version that are to be made again: it is not complete without them.
    renewing: Mapped[list[uuid.UUID]] = uuid_list()
    created_at: Mapped[datetime] = created_at_col()


class DeliveryItem(Base):
    __tablename__ = "delivery_items"
    __table_args__ = (
        Index(
            "ix_delivery_items_licence_until",
            "licence_until",
            postgresql_where=text("licence_until IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    delivery_id: Mapped[uuid.UUID] = ref("deliveries", index=True)
    blob_id: Mapped[uuid.UUID] = ref("blobs", "RESTRICT")
    # What the client sees of it before downloading. Null: nothing can be shown of this kind.
    preview_blob_id: Mapped[uuid.UUID | None] = ref("blobs", "RESTRICT", index=True)
    original_name: Mapped[str] = text_field(200)
    name: Mapped[str] = text_field(120)
    format: Mapped[str] = text_field(12)
    width: Mapped[int | None]
    height: Mapped[int | None]
    project_id: Mapped[uuid.UUID | None] = ref("projects", "SET NULL", index=True)
    review_id: Mapped[uuid.UUID | None] = ref("reviews", "SET NULL")
    source_hash: Mapped[str | None] = mapped_column(String(64))
    path: Mapped[str] = text_field(600, "")
    approval_status: Mapped[str | None] = mapped_column(String(20))
    # The stored design this file was made from, and how: without them it cannot be made again.
    snapshot_id: Mapped[uuid.UUID | None] = ref("project_snapshots", "NO ACTION")
    recipe: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    replaced_by: Mapped[uuid.UUID | None] = ref("delivery_items", "SET NULL")
    # The file of the earlier version this one takes the place of; `carried`: with the same bytes.
    renews_id: Mapped[uuid.UUID | None] = ref("delivery_items", "SET NULL")
    carried: Mapped[bool] = mapped_column(default=False, server_default=false())
    # What the last comparison with the design found, and at which revision of the design.
    checked_revision: Mapped[int | None]
    checked_changes: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    page_gone: Mapped[bool | None]
    # "Changed, and that is fine": this file is meant to stay as it was.
    intended_at: Mapped[datetime | None] = stamp()
    # What the file is made of, with credits. Null: not made from a design, so nothing is known.
    materials: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    # The first day a licence in a sent file ends, and the end somebody was told about.
    licence_until: Mapped[date | None]
    licence_told: Mapped[date | None]
    created_at: Mapped[datetime] = moment(clock=True)


class DeliveryContent(Base):
    """One thing a delivered file contains, worked out by the server from its snapshot."""

    __tablename__ = "delivery_contents"
    __table_args__ = (
        Index("ix_delivery_contents_org_print", "org_id", "print"),
        Index("ix_delivery_contents_org_kind", "org_id", "kind"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    item_id: Mapped[uuid.UUID] = ref("delivery_items", index=True)
    kind: Mapped[str] = text_field(10)  # asset | color | font | component | text
    ref: Mapped[str] = text_field(200)
    print: Mapped[str] = mapped_column(String(64))
    label: Mapped[str] = text_field(200, "")
    text: Mapped[str | None] = mapped_column(Text)
    places: Mapped[list[dict[str, str]]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = created_at_col()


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

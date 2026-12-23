"""deliveries, their items and events

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

from migrations.helpers import link, org_table, stamp, text_col

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    t = "deliveries"
    org_table(
        t,
        *link(t, "workspace_id", "workspaces"),
        *link(t, "job_id", "jobs", True, "SET NULL"),
        text_col("title", 200),
        text_col("message", None, ""),
        text_col("status", 8, "draft"),
        text_col("naming_pattern", 200),
        text_col("folder_pattern", 200, ""),
        *link(t, "archive_blob_id", "blobs", True, "RESTRICT"),
        sa.Column("manifest", pg.JSONB(), nullable=True),
        stamp("sent_at"),
        *link(t, "sent_by", "users", True, "SET NULL"),
        text_col("override_reason", None, ""),
        *link(t, "created_by", "users"),
        sa.CheckConstraint("status IN ('draft','ready','sent')", name=op.f("ck_deliveries_status")),
    )
    op.create_index("ix_deliveries_org_created", t, ["org_id", "created_at", "id"])

    t = "delivery_items"
    org_table(
        t,
        *link(t, "delivery_id", "deliveries"),
        *link(t, "blob_id", "blobs", False, "RESTRICT"),
        text_col("original_name", 200),
        text_col("name", 120),
        text_col("format", 12),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        *link(t, "project_id", "projects", True, "SET NULL"),
        *link(t, "review_id", "reviews", True, "SET NULL"),
        sa.Column("source_hash", sa.String(64), nullable=True),
        text_col("path", 600, ""),
        sa.Column("approval_status", sa.String(20), nullable=True),
        created_default=sa.text("clock_timestamp()"),
    )
    op.create_index("ix_delivery_items_delivery_id", t, ["delivery_id"])

    t = "delivery_events"
    org_table(
        t,
        *link(t, "delivery_id", "deliveries"),
        text_col("kind", 12),
        sa.Column("link_id", sa.Uuid(), nullable=True),
        *link(t, "user_id", "users", True, "SET NULL"),
        text_col("actor_name", 200, ""),
        text_col("actor_email", 320, ""),
        *link(t, "item_id", "delivery_items", True),
        created_default=sa.text("clock_timestamp()"),
    )
    op.create_index("ix_delivery_events_delivery_id", t, ["delivery_id"])

    op.create_foreign_key(
        "fk_share_links_delivery_id_deliveries",
        "share_links",
        "deliveries",
        ["delivery_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    op.drop_constraint("fk_share_links_delivery_id_deliveries", "share_links")
    for table in ("delivery_events", "delivery_items", "deliveries"):
        op.drop_table(table)

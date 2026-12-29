"""Who is on a project now, and what each delivered file contains.

Revision ID: 0014
Revises: 0013
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

from migrations.helpers import link, org_table, stamp, text_col

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    t = "presence"
    org_table(
        t,
        *link(t, "project_id", "projects"),
        *link(t, "user_id", "users"),
        sa.Column("tab_id", sa.String(40), nullable=False),
        text_col("page_id", 64, ""),
        sa.Column("can_edit", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("clock_timestamp()"),
        ),
        sa.UniqueConstraint("project_id", "user_id", "tab_id", name="uq_presence_project_id"),
    )

    op.add_column("deliveries", sa.Column("replaces_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_deliveries_replaces_id_deliveries",
        "deliveries",
        "deliveries",
        ["replaces_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_deliveries_replaces_id", "deliveries", ["replaces_id"])
    op.add_column(
        "deliveries",
        sa.Column("old_links", sa.Boolean(), nullable=False, server_default=sa.true()),
    )

    items = "delivery_items"
    op.add_column(items, sa.Column("snapshot_id", sa.Uuid(), nullable=True))
    op.add_column(items, sa.Column("recipe", pg.JSONB(), nullable=True))
    op.add_column(items, sa.Column("replaced_by", sa.Uuid(), nullable=True))
    op.add_column(items, stamp("intended_at"))
    # A snapshot a delivered file was made from cannot be removed on its own.
    op.create_foreign_key(
        "fk_delivery_items_snapshot_id_project_snapshots",
        items,
        "project_snapshots",
        ["snapshot_id"],
        ["id"],
    )
    op.create_foreign_key(
        "fk_delivery_items_replaced_by_delivery_items",
        items,
        items,
        ["replaced_by"],
        ["id"],
        ondelete="SET NULL",
    )

    t = "delivery_contents"
    org_table(
        t,
        *link(t, "item_id", "delivery_items"),
        text_col("kind", 10),
        text_col("ref", 200),
        sa.Column("print", sa.String(64), nullable=False),
        text_col("label", 200, ""),
        sa.Column("text", sa.Text(), nullable=True),
        sa.Column("places", pg.JSONB(), nullable=False),
    )
    op.create_index("ix_delivery_contents_item_id", t, ["item_id"])
    op.create_index("ix_delivery_contents_org_print", t, ["org_id", "print"])


def downgrade() -> None:
    op.drop_table("delivery_contents")
    for name in (
        "fk_delivery_items_replaced_by_delivery_items",
        "fk_delivery_items_snapshot_id_project_snapshots",
    ):
        op.drop_constraint(name, "delivery_items")
    for column in ("intended_at", "replaced_by", "recipe", "snapshot_id"):
        op.drop_column("delivery_items", column)
    op.drop_index("ix_deliveries_replaces_id", "deliveries")
    op.drop_constraint("fk_deliveries_replaces_id_deliveries", "deliveries")
    op.drop_column("deliveries", "replaces_id")
    op.drop_column("deliveries", "old_links")
    op.drop_table("presence")

"""Find what was delivered, see what is out of date, and make new versions of it.

Revision ID: 0018
Revises: 0017
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None

ITEMS = "delivery_items"
RENEWS = "fk_delivery_items_renews_id_delivery_items"


def upgrade() -> None:
    op.add_column(ITEMS, sa.Column("renews_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(RENEWS, ITEMS, ITEMS, ["renews_id"], ["id"], ondelete="SET NULL")
    op.add_column(
        ITEMS, sa.Column("carried", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    # What comparing the file with the design found, and at which revision of the design.
    op.add_column(ITEMS, sa.Column("checked_revision", sa.Integer(), nullable=True))
    op.add_column(ITEMS, sa.Column("checked_changes", pg.JSONB(), nullable=True))
    op.add_column(ITEMS, sa.Column("page_gone", sa.Boolean(), nullable=True))
    op.create_index("ix_delivery_items_project_id", ITEMS, ["project_id"])
    op.add_column(
        "deliveries",
        sa.Column("renewing", pg.ARRAY(sa.Uuid()), nullable=False, server_default="{}"),
    )
    op.create_index("ix_deliveries_org_sent", "deliveries", ["org_id", "sent_at"])
    op.create_index("ix_delivery_contents_org_kind", "delivery_contents", ["org_id", "kind"])


def downgrade() -> None:
    op.drop_index("ix_delivery_contents_org_kind", "delivery_contents")
    op.drop_index("ix_deliveries_org_sent", "deliveries")
    op.drop_column("deliveries", "renewing")
    op.drop_index("ix_delivery_items_project_id", ITEMS)
    op.drop_constraint(RENEWS, ITEMS)
    for column in ("page_gone", "checked_changes", "checked_revision", "carried", "renews_id"):
        op.drop_column(ITEMS, column)

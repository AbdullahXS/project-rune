"""A picture of every delivered file, for whoever opens the link before downloading anything.

Revision ID: 0028
Revises: 0027
"""

from alembic import op

from migrations.helpers import fk, ref

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None

TABLE = "delivery_items"


def upgrade() -> None:
    op.add_column(TABLE, ref("preview_blob_id", True))
    constraint = fk(TABLE, "preview_blob_id", "blobs", "RESTRICT")
    op.create_foreign_key(
        constraint.name, TABLE, "blobs", ["preview_blob_id"], ["id"], ondelete="RESTRICT"
    )
    op.create_index("ix_delivery_items_preview_blob_id", TABLE, ["preview_blob_id"])


def downgrade() -> None:
    op.drop_column(TABLE, "preview_blob_id")

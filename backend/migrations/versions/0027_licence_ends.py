"""When a licence in a delivered file ends, and whether somebody was told.

Revision ID: 0027
Revises: 0026
"""

import sqlalchemy as sa
from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None

TABLE = "delivery_items"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("licence_until", sa.Date(), nullable=True))
    op.add_column(TABLE, sa.Column("licence_told", sa.Date(), nullable=True))
    op.create_index(
        "ix_delivery_items_licence_until",
        TABLE,
        ["licence_until"],
        postgresql_where=sa.text("licence_until IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_delivery_items_licence_until", table_name=TABLE)
    op.drop_column(TABLE, "licence_told")
    op.drop_column(TABLE, "licence_until")

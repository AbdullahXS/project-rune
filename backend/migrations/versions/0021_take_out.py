"""An organisation's work as an archive, and finding what is due for erasure.

Revision ID: 0021
Revises: 0020
"""

import sqlalchemy as sa
from alembic import op

from migrations.helpers import link, org_table, stamp, text_col

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None

DELETED = ("projects", "resources", "organisations")


def upgrade() -> None:
    t = "takeouts"
    org_table(
        t,
        *link(t, "requested_by", "users", True, "SET NULL"),
        text_col("status", 10, "waiting"),
        sa.Column("bytes", sa.BigInteger(), nullable=False, server_default="0"),
        stamp("finished_at"),
        stamp("expires_at"),
    )
    for table in DELETED:
        op.add_column(table, stamp("erase_after"))
        # Nobody was told of a limit when these were deleted, so it begins today.
        op.execute(
            f"UPDATE {table} SET erase_after = now() + interval '30 days' "  # noqa: S608
            "WHERE deleted_at IS NOT NULL"
        )
        op.create_index(
            f"ix_{table}_erase_after",
            table,
            ["erase_after"],
            postgresql_where=sa.text("erase_after IS NOT NULL"),
        )


def downgrade() -> None:
    for table in DELETED:
        op.drop_index(f"ix_{table}_erase_after", table)
        op.drop_column(table, "erase_after")
    op.drop_table("takeouts")

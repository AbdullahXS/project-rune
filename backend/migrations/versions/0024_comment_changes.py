"""What was changed for a comment, written down when somebody resolves it.

Revision ID: 0024
Revises: 0023
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

from migrations.helpers import link, org_table

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    t = "comment_changes"
    org_table(
        t,
        *link(t, "comment_id", "review_comments"),
        *link(t, "from_snapshot_id", "project_snapshots"),
        sa.Column("to_revision", sa.Integer(), nullable=False),
        # The objects with what is different about them, as they were compared at that time.
        sa.Column("objects", JSONB(), nullable=False),
        sa.Column("total", sa.Integer(), nullable=False),
        *link(t, "created_by", "users", True, "SET NULL"),
        sa.UniqueConstraint("comment_id", name="uq_comment_changes_comment_id"),
    )


def downgrade() -> None:
    op.drop_table("comment_changes")

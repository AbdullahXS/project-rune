"""What colleagues say to each other in a project, and who changed a project last.

Revision ID: 0030
Revises: 0029
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from migrations.helpers import CLOCK, fk, link, org_table, ref, stamp

revision = "0030"
down_revision = "0029"
branch_labels = None
depends_on = None

TABLE = "project_comments"
# Whose work a stored design is. Unknown for everything from before this version.
CHANGED = ("projects", "project_snapshots")


def upgrade() -> None:
    org_table(
        TABLE,
        *link(TABLE, "project_id", "projects"),
        *link(TABLE, "parent_id", TABLE, nullable=True),
        sa.Column("page_id", sa.String(64), nullable=True),
        sa.Column("node_id", sa.String(64), nullable=True),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("mentions", postgresql.ARRAY(sa.Uuid()), server_default="{}", nullable=False),
        *link(TABLE, "author_id", "users"),
        stamp("resolved_at"),
        *link(TABLE, "resolved_by", "users", nullable=True, ondelete="SET NULL"),
        stamp("edited_at"),
        stamp("deleted_at"),
        created_default=CLOCK,
    )
    op.create_index(f"ix_{TABLE}_project_id", TABLE, ["project_id"])
    for table in CHANGED:
        op.add_column(table, ref("changed_by", nullable=True))
        constraint = fk(table, "changed_by", "users", "SET NULL")
        op.create_foreign_key(
            constraint.name, table, "users", ["changed_by"], ["id"], ondelete="SET NULL"
        )


def downgrade() -> None:
    for table in CHANGED:
        op.drop_column(table, "changed_by")
    op.drop_table(TABLE)

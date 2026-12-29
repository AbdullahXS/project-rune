"""What somebody in an open project has selected, for the others in it to see.

Revision ID: 0029
Revises: 0028
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0029"
down_revision = "0028"
branch_labels = None
depends_on = None


def upgrade() -> None:
    column = sa.Column(
        "selected", postgresql.ARRAY(sa.String(64)), server_default="{}", nullable=False
    )
    op.add_column("presence", column)


def downgrade() -> None:
    op.drop_column("presence", "selected")

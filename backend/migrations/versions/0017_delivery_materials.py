"""What each delivered file is made of: pictures, fonts and other materials, with their credits.

Revision ID: 0017
Revises: 0016
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("delivery_items", sa.Column("materials", pg.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("delivery_items", "materials")

"""Which exporter made a version of a website, and the last number a site has given out.

Revision ID: 0026
Revises: 0025
"""

import sqlalchemy as sa
from alembic import op

revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 0: from before pictures were cut to what is shown and lost their notes.
    op.add_column(
        "publication_versions",
        sa.Column("exporter", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "publications", sa.Column("last_number", sa.Integer(), server_default="0", nullable=False)
    )
    op.execute(
        "UPDATE publications p SET last_number = coalesce("
        "(SELECT max(v.number) FROM publication_versions v WHERE v.publication_id = p.id), 0)"
    )


def downgrade() -> None:
    op.drop_column("publications", "last_number")
    op.drop_column("publication_versions", "exporter")

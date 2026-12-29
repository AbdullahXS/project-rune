"""What a client sees of a review: drawn pages and a fixed list of files, never the project.

Revision ID: 0025
Revises: 0024
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

from migrations.helpers import link, org_table, text_col

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    t = "review_views"
    org_table(
        t,
        # Null until the review is opened, like a film.
        *link(t, "review_id", "reviews", True),
        *link(t, "project_id", "projects"),
        *link(t, "added_by", "users"),
        text_col("content_hash", 64),
        sa.Column("pages", JSONB(), nullable=False),
        sa.Column("nodes", JSONB(), nullable=False),
        sa.UniqueConstraint("review_id", name="uq_review_views_review_id"),
    )
    op.create_index("ix_review_views_project_id", t, ["project_id"])

    t = "review_view_files"
    org_table(
        t,
        *link(t, "view_id", "review_views"),
        *link(t, "blob_id", "blobs", False, "RESTRICT"),
        text_col("name", 40),
        sa.UniqueConstraint("view_id", "name", name="uq_review_view_files_view_name"),
    )
    op.create_index("ix_review_view_files_blob_id", t, ["blob_id"])


def downgrade() -> None:
    op.drop_table("review_view_files")
    op.drop_table("review_views")

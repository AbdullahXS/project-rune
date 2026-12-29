"""Film review: the rendered film of a round, and comments at a time or a range.

Revision ID: 0022
Revises: 0021
"""

import sqlalchemy as sa
from alembic import op

from migrations.helpers import link, org_table, text_col

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    t = "review_films"
    org_table(
        t,
        # Null until the review is opened: the film is there before anybody is asked to watch it.
        *link(t, "review_id", "reviews", True),
        *link(t, "project_id", "projects"),
        *link(t, "blob_id", "blobs", False, "RESTRICT"),
        *link(t, "added_by", "users"),
        text_col("composition_id", 64),
        text_col("name", 200),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("fps", sa.Double(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        text_col("subtitles", None, ""),
        sa.UniqueConstraint(
            "review_id", "composition_id", name="uq_review_films_review_composition"
        ),
        sa.CheckConstraint("duration_ms > 0 AND fps > 0", name=op.f("ck_review_films_length")),
    )
    op.create_index("ix_review_films_blob_id", t, ["blob_id"])
    op.create_index("ix_review_films_project_id", t, ["project_id"])

    t = "review_comments"
    op.add_column(t, sa.Column("composition_id", sa.String(64), nullable=True))
    op.add_column(t, sa.Column("start_ms", sa.Integer(), nullable=True))
    op.add_column(t, sa.Column("end_ms", sa.Integer(), nullable=True))
    op.create_check_constraint(
        op.f("ck_review_comments_time"),
        t,
        "(start_ms IS NULL AND end_ms IS NULL) OR (composition_id IS NOT NULL AND start_ms >= 0"
        " AND (end_ms IS NULL OR end_ms > start_ms))",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_review_comments_time"), "review_comments")
    for column in ("end_ms", "start_ms", "composition_id"):
        op.drop_column("review_comments", column)
    op.drop_table("review_films")

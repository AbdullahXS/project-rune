"""reviews, reviewers, decisions, comments and share links

Revision ID: 0008
Revises: 0007
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

from migrations.helpers import link, org_table, stamp, text_col

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

CLOCK = sa.text("clock_timestamp()")


def _check(table: str, name: str, expr: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(expr, name=op.f(f"ck_{table}_{name}"))


def upgrade() -> None:
    t = "reviews"
    org_table(
        t,
        *link(t, "workspace_id", "workspaces"),
        *link(t, "project_id", "projects"),
        *link(t, "job_id", "jobs", True, "SET NULL"),
        # RESTRICT: what was approved must stay readable.
        *link(t, "snapshot_id", "project_snapshots", False, "RESTRICT"),
        text_col("title", 200),
        sa.Column("round", sa.Integer(), server_default="1", nullable=False),
        text_col("status", 20, "open"),
        text_col("policy", 4, "all"),
        sa.Column("due_date", sa.Date(), nullable=True),
        text_col("content_hash", 64),
        *link(t, "previous_id", "reviews", True, "SET NULL"),
        *link(t, "created_by", "users"),
        stamp("decided_at"),
        stamp("due_soon_sent_at"),
        _check(
            t,
            "status",
            "status IN ('open','approved','changes_requested','superseded','cancelled')",
        ),
        _check(t, "policy", "policy IN ('all','any')"),
    )
    op.create_index("ix_reviews_project_id", t, ["project_id"])

    t = "review_assets"
    org_table(
        t,
        *link(t, "review_id", "reviews"),
        *link(t, "blob_id", "blobs", False, "RESTRICT"),
        sa.UniqueConstraint("review_id", "blob_id", name="uq_review_assets_review_blob"),
    )

    t = "review_reviewers"
    org_table(
        t,
        *link(t, "review_id", "reviews"),
        *link(t, "user_id", "users", True),
        text_col("email", 320, ""),
        text_col("name", 200, ""),
        # Set for a reviewer who introduced themselves through an unnamed share link.
        sa.Column("via_link_id", sa.Uuid(), nullable=True),
        created_default=CLOCK,
    )
    op.create_index("ix_review_reviewers_review_id", t, ["review_id"])

    t = "review_decisions"
    org_table(
        t,
        *link(t, "review_id", "reviews"),
        *link(t, "reviewer_id", "review_reviewers"),
        text_col("decision", 20),
        text_col("note", None, ""),
        stamp("superseded_at"),
        _check(t, "decision", "decision IN ('approved','changes_requested')"),
        created_default=CLOCK,
    )
    op.create_index("ix_review_decisions_review_id", t, ["review_id"])
    op.create_index(
        "uq_review_decisions_current",
        t,
        ["reviewer_id"],
        unique=True,
        postgresql_where=sa.text("superseded_at IS NULL"),
    )

    t = "share_links"
    org_table(
        t,
        *link(t, "workspace_id", "workspaces"),
        text_col("kind", 8),
        *link(t, "review_id", "reviews", True),
        sa.Column("delivery_id", sa.Uuid(), nullable=True),  # constraint added with deliveries
        text_col("token_hash", 64),
        sa.Column("permissions", pg.ARRAY(sa.String(10)), nullable=False),
        stamp("expires_at", False),
        stamp("revoked_at"),
        sa.Column("passcode_hash", sa.String(255), nullable=True),
        sa.Column("failed_attempts", sa.Integer(), server_default="0", nullable=False),
        stamp("locked_until"),
        text_col("recipient_name", 200, ""),
        text_col("recipient_email", 320, ""),
        *link(t, "reviewer_id", "review_reviewers", True),
        *link(t, "created_by", "users"),
        stamp("last_used_at"),
        sa.UniqueConstraint("token_hash", name="uq_share_links_token_hash"),
        _check(t, "kind", "kind IN ('review','delivery')"),
    )

    t = "review_comments"
    org_table(
        t,
        *link(t, "review_id", "reviews"),
        *link(t, "parent_id", "review_comments", True),
        sa.Column("page_id", sa.String(64), nullable=True),
        sa.Column("node_id", sa.String(64), nullable=True),
        sa.Column("x", sa.Double(), nullable=True),
        sa.Column("y", sa.Double(), nullable=True),
        text_col("body"),
        sa.Column("internal", sa.Boolean(), server_default="false", nullable=False),
        *link(t, "author_id", "users", True),
        *link(t, "reviewer_id", "review_reviewers", True, "SET NULL"),
        sa.Column("link_id", sa.Uuid(), nullable=True),
        text_col("author_name", 200, ""),
        text_col("author_email", 320, ""),
        stamp("resolved_at"),
        *link(t, "resolved_by", "users", True, "SET NULL"),
        stamp("edited_at"),
        stamp("deleted_at"),
        created_default=CLOCK,
    )
    op.create_index("ix_review_comments_review_id", t, ["review_id"])


def downgrade() -> None:
    for table in (
        "review_comments",
        "share_links",
        "review_decisions",
        "review_reviewers",
        "review_assets",
        "reviews",
    ):
        op.drop_table(table)

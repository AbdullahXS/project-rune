"""durable job queue, activity feed, notifications

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from migrations.helpers import CLOCK, created, fk, pk, ref, stamp, text_col

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    t = "jobs_queue"
    op.create_table(
        t,
        *pk(t),
        text_col("kind", 60),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
        sa.Column(
            "run_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("max_attempts", sa.Integer(), server_default="8", nullable=False),
        stamp("locked_at"),
        sa.Column("last_error", sa.String(500), nullable=True),
        stamp("done_at"),
        stamp("failed_at"),
        created(),
    )
    op.create_index("ix_jobs_queue_due", t, ["run_at"])

    t = "activity"
    op.create_table(
        t,
        *pk(t),
        ref("org_id"),
        fk(t, "org_id", "organisations"),
        ref("actor_id", True),
        fk(t, "actor_id", "users", "SET NULL"),
        text_col("verb", 60),
        text_col("object_type", 40),
        ref("object_id"),
        ref("workspace_id", True),
        fk(t, "workspace_id", "workspaces"),
        sa.Column("meta", postgresql.JSONB(), server_default="{}", nullable=False),
        created(CLOCK),
    )
    op.create_index("ix_activity_org_id", t, ["org_id"])
    op.create_index(
        "ix_activity_org_created", t, ["org_id", sa.text("created_at DESC"), sa.text("id DESC")]
    )

    t = "notifications"
    op.create_table(
        t,
        *pk(t),
        ref("user_id"),
        fk(t, "user_id", "users"),
        ref("org_id", True),
        fk(t, "org_id", "organisations"),
        text_col("kind", 60),
        text_col("title", 200),
        text_col("body", None, ""),
        sa.Column("object_type", sa.String(40), nullable=True),
        ref("object_id", True),
        stamp("read_at"),
        created(CLOCK),
    )
    op.create_index("ix_notifications_org_id", t, ["org_id"])
    op.create_index(
        "ix_notifications_user_created",
        t,
        ["user_id", sa.text("created_at DESC"), sa.text("id DESC")],
    )


def downgrade() -> None:
    for table in ("notifications", "activity", "jobs_queue"):
        op.drop_table(table)

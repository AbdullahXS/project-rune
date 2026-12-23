"""requests, briefs, jobs, tasks, discussion, procedures, presets, notification preferences

Revision ID: 0007
Revises: 0006
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

from migrations.helpers import link, org_table, stamp, text_col

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

_uuids = pg.ARRAY(pg.UUID(as_uuid=True))


def _updated() -> sa.Column:
    return sa.Column(
        "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _json(name: str, default: str) -> sa.Column:
    return sa.Column(name, pg.JSONB(), server_default=default, nullable=False)


def _check(table: str, name: str, column: str, values: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"{column} IN ({values})", name=op.f(f"ck_{table}_{name}"))


PRIORITIES = "'low','normal','high','urgent'"


def upgrade() -> None:
    t = "procedures"
    org_table(
        t,
        *link(t, "workspace_id", "workspaces"),
        text_col("name", 200),
        text_col("title_template", 200),
        text_col("description", None, ""),
        text_col("priority", 8, "normal"),
        sa.Column("due_offset_days", sa.Integer(), nullable=True),
        sa.Column("assignee_ids", _uuids, server_default="{}", nullable=False),
        _json("tasks", "[]"),
        _json("brief", "{}"),
        sa.Column("recurrence", sa.String(8), nullable=True),
        text_col("timezone", 64, "UTC"),
        sa.Column("anchor", sa.DateTime(), nullable=True),
        stamp("next_run_at"),
        sa.Column("active", sa.Boolean(), server_default="true", nullable=False),
        *link(t, "created_by", "users"),
        _check(t, "recurrence", "recurrence", "'daily','weekly','monthly'"),
        _check(t, "priority", "priority", PRIORITIES),
    )
    op.create_index("ix_procedures_due", t, ["next_run_at"])

    t = "jobs"
    org_table(
        t,
        *link(t, "workspace_id", "workspaces"),
        text_col("title", 200),
        text_col("description", None, ""),
        text_col("priority", 8, "normal"),
        sa.Column("due_date", sa.Date(), nullable=True),
        text_col("status", 20, "backlog"),
        *link(t, "project_id", "projects", True, "SET NULL"),
        sa.Column("position", sa.Double(), server_default="0", nullable=False),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        *link(t, "created_by", "users"),
        sa.Column("due_soon_sent_for", sa.Date(), nullable=True),
        _updated(),
        _check(t, "priority", "priority", PRIORITIES),
        _check(
            t,
            "status",
            "status",
            "'backlog','in_production','in_review','changes_requested','approved','delivered',"
            "'cancelled'",
        ),
    )
    op.create_index("ix_jobs_org_board", t, ["org_id", "position", "id"])
    op.create_index("ix_jobs_org_created", t, ["org_id", "created_at", "id"])

    t = "procedure_runs"
    org_table(
        t,
        *link(t, "procedure_id", "procedures"),
        stamp("occurrence", False),
        *link(t, "job_id", "jobs"),
        sa.UniqueConstraint("procedure_id", "occurrence", name="uq_procedure_runs_occurrence"),
    )

    t = "job_people"
    org_table(
        t,
        *link(t, "job_id", "jobs"),
        *link(t, "user_id", "users"),
        text_col("role", 12),
        sa.UniqueConstraint("job_id", "user_id", "role", name="uq_job_people_job_user_role"),
        _check(t, "role", "role", "'assignee','stakeholder'"),
    )
    op.create_index("ix_job_people_user_id", t, ["user_id"])

    t = "tasks"
    org_table(
        t,
        *link(t, "job_id", "jobs"),
        text_col("title", 300),
        *link(t, "assignee_id", "users", True, "SET NULL"),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("position", sa.Double(), server_default="0", nullable=False),
        stamp("done_at"),
        sa.Column("due_soon_sent_for", sa.Date(), nullable=True),
    )
    op.create_index("ix_tasks_job_id", t, ["job_id"])

    t = "job_comments"
    org_table(
        t,
        *link(t, "job_id", "jobs"),
        *link(t, "author_id", "users"),
        text_col("body"),
        sa.Column("mentions", _uuids, server_default="{}", nullable=False),
        stamp("edited_at"),
        stamp("deleted_at"),
        created_default=sa.text("clock_timestamp()"),
    )
    op.create_index("ix_job_comments_job_id", t, ["job_id"])

    t = "requests"
    org_table(
        t,
        *link(t, "workspace_id", "workspaces"),
        text_col("title", 200),
        text_col("category", 80, ""),
        text_col("description", None, ""),
        text_col("priority", 8, "normal"),
        sa.Column("wanted_by", sa.Date(), nullable=True),
        text_col("status", 12, "submitted"),
        text_col("decline_reason", None, ""),
        *link(t, "created_by", "users"),
        *link(t, "job_id", "jobs", True, "SET NULL"),
        _updated(),
        _check(t, "priority", "priority", PRIORITIES),
        _check(t, "status", "status", "'submitted','accepted','declined','withdrawn'"),
    )
    op.create_index("ix_requests_org_created", t, ["org_id", "created_at", "id"])

    t = "request_attachments"
    org_table(
        t,
        *link(t, "request_id", "requests"),
        *link(t, "blob_id", "blobs", False, "RESTRICT"),
        text_col("filename", 200),
        *link(t, "uploaded_by", "users"),
    )
    op.create_index("ix_request_attachments_request_id", t, ["request_id"])

    t = "briefs"
    org_table(
        t,
        *link(t, "request_id", "requests", True),
        *link(t, "job_id", "jobs", True),
        _json("content", "{}"),
        _updated(),
        sa.UniqueConstraint("request_id", name="uq_briefs_request_id"),
        sa.UniqueConstraint("job_id", name="uq_briefs_job_id"),
    )

    t = "brief_templates"
    org_table(t, text_col("name", 200), _json("content", "{}"))

    t = "presets"
    org_table(
        t,
        text_col("kind", 8),
        text_col("name", 200),
        _json("config", "{}"),
        sa.UniqueConstraint("org_id", "kind", "name", name="uq_presets_org_kind_name"),
        _check(t, "kind", "kind", "'export','naming'"),
    )

    # Personal settings: no org_id, keyed by user.
    op.create_table(
        "notification_preferences",
        *link("notification_preferences", "user_id", "users"),
        _json("preferences", "{}"),
        sa.PrimaryKeyConstraint("user_id", name="pk_notification_preferences"),
    )
    op.execute("GRANT SELECT ON notification_preferences TO rune_app")


def downgrade() -> None:
    for table in (
        "notification_preferences",
        "presets",
        "brief_templates",
        "briefs",
        "request_attachments",
        "requests",
        "job_comments",
        "tasks",
        "job_people",
        "procedure_runs",
        "jobs",
        "procedures",
    ):
        op.drop_table(table)

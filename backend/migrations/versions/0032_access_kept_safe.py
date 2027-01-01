"""Waits after failed sign-ins, tokens used seconds late, and what the publishing server's own role may see (ADR-0055).

The policies name the role by its name only, so they hold whether or not it exists: it is made by
`app/db_roles.py`, not here, because a database may not allow a migration to make roles.

Revision ID: 0032
Revises: 0031
"""

import sqlalchemy as sa
from alembic import op

from migrations.helpers import stamp

revision = "0032"
down_revision = "0031"
branch_labels = None
depends_on = None

LEFT_BY_VISITORS = ("form_messages", "publication_reports", "visit_counts")


def upgrade() -> None:
    op.create_table(
        "sign_in_waits",
        sa.Column("key", sa.String(64), nullable=False),
        sa.Column("failures", sa.Integer(), nullable=False),
        stamp("wait_until", nullable=False),
        stamp("last_at", nullable=False),
        stamp("mailed_at"),
        sa.PrimaryKeyConstraint("key", name="pk_sign_in_waits"),
    )
    op.create_index("ix_sign_in_waits_last_at", "sign_in_waits", ["last_at"])

    op.add_column(
        "refresh_tokens",
        sa.Column("late_uses", sa.SmallInteger(), server_default="0", nullable=False),
    )

    op.execute(
        "CREATE POLICY published_only ON blobs AS RESTRICTIVE USING "
        "(current_user <> 'rune_publish' OR EXISTS "
        "(SELECT 1 FROM published_files f WHERE f.blob_id = blobs.id))"
    )
    # What a visitor leaves belongs to whoever has the site.
    owner = "(SELECT p.org_id FROM publications p WHERE p.id = publication_id)"
    check = f"current_user <> 'rune_publish' OR org_id IS NOT DISTINCT FROM {owner}"
    for table in LEFT_BY_VISITORS:
        op.execute(
            f"CREATE POLICY of_the_site ON {table} AS RESTRICTIVE FOR INSERT WITH CHECK ({check})"
        )
    # Not forced: whoever owns the table, as in the Windows app, is not asked.
    op.execute("ALTER TABLE jobs_queue ENABLE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY left_by_publishing ON jobs_queue "
        "USING (current_user <> 'rune_publish') "
        "WITH CHECK (current_user <> 'rune_publish' OR kind = 'visitors.tell')"
    )


def downgrade() -> None:
    op.execute("DROP POLICY left_by_publishing ON jobs_queue")
    op.execute("ALTER TABLE jobs_queue DISABLE ROW LEVEL SECURITY")
    for table in LEFT_BY_VISITORS:
        op.execute(f"DROP POLICY of_the_site ON {table}")
    op.execute("DROP POLICY published_only ON blobs")
    op.drop_column("refresh_tokens", "late_uses")
    op.drop_table("sign_in_waits")

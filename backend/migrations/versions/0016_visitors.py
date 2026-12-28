"""Visitors of published sites: form messages and visit counts (ADR-0035).

Revision ID: 0016
Revises: 0015
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from migrations.helpers import ORG, created, fk, link, pk, ref

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def _table(table: str, *columns: sa.schema.SchemaItem) -> None:
    """As in 0015: org_id is null for personal projects, which the app role never sees."""
    op.create_table(
        table,
        *pk(table),
        ref("org_id", True),
        fk(table, "org_id", "organisations"),
        *columns,
        created(),
    )
    op.create_index(f"ix_{table}_org_id", table, ["org_id"])
    expr = f"current_user <> 'rune_app' OR org_id = {ORG}"
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({expr}) WITH CHECK ({expr})")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO rune_app")


def upgrade() -> None:
    op.add_column(
        "publications",
        sa.Column("count_visits", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "publications",
        sa.Column("message_days", sa.Integer(), nullable=False, server_default="90"),
    )
    op.add_column(
        "publication_versions",
        sa.Column("forms", postgresql.JSONB(), nullable=False, server_default="{}"),
    )

    t = "form_messages"
    _table(
        t,
        *link(t, "publication_id", "publications"),
        sa.Column("page", sa.String(100), nullable=False),
        sa.Column("answers", postgresql.JSONB(), nullable=False),
    )
    op.create_index("ix_form_messages_publication_id", t, ["publication_id", "created_at"])

    t = "visit_counts"
    _table(
        t,
        *link(t, "publication_id", "publications"),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("page", sa.String(100), nullable=False),
        sa.Column("views", sa.Integer(), nullable=False),
        sa.UniqueConstraint("publication_id", "day", "page", name="uq_visit_counts_publication_id"),
    )


def downgrade() -> None:
    op.drop_table("visit_counts")
    op.drop_table("form_messages")
    op.drop_column("publication_versions", "forms")
    op.drop_column("publications", "message_days")
    op.drop_column("publications", "count_visits")

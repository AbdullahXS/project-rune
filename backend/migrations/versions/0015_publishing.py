"""Published sites (ADR-0029).

Revision ID: 0015
Revises: 0014
"""

import sqlalchemy as sa
from alembic import op

from migrations.helpers import ORG, created, fk, link, pk, ref, stamp

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

TABLES = ("publications", "publication_versions", "published_files", "publication_reports")


def _table(table: str, *columns: sa.schema.SchemaItem) -> None:
    """Like org_table, but org_id is null for personal projects, which the app role never sees."""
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
    t = "publications"
    _table(
        t,
        *link(t, "project_id", "projects"),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("password_hash", sa.String(200)),
        sa.Column("password_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("indexable", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("live_number", sa.Integer()),
        stamp("published_at"),
        *link(t, "published_by", "users", True, "SET NULL"),
        stamp("unpublished_at"),
        *link(t, "unpublished_by", "users", True, "SET NULL"),
        stamp("blocked_at"),
        sa.UniqueConstraint("project_id", name="uq_publications_project_id"),
        sa.UniqueConstraint("name", name="uq_publications_name"),
    )

    t = "publication_versions"
    _table(
        t,
        *link(t, "publication_id", "publications"),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("home", sa.String(100), nullable=False),
        sa.Column("bytes", sa.Integer(), nullable=False),
        *link(t, "created_by", "users", True, "SET NULL"),
        sa.UniqueConstraint(
            "publication_id", "number", name="uq_publication_versions_publication_id"
        ),
    )

    t = "published_files"
    _table(
        t,
        *link(t, "version_id", "publication_versions"),
        sa.Column("path", sa.String(200), nullable=False),
        ref("blob_id"),
        # No cascade: a file on show cannot be removed from under the site.
        sa.ForeignKeyConstraint(["blob_id"], ["blobs.id"], name=f"fk_{t}_blob_id_blobs"),
        sa.UniqueConstraint("version_id", "path", name="uq_published_files_version_id"),
    )
    op.create_index("ix_published_files_blob_id", t, ["blob_id"])

    t = "publication_reports"
    _table(
        t,
        *link(t, "publication_id", "publications"),
        sa.Column("reason", sa.Text(), nullable=False),
        stamp("resolved_at"),
    )
    op.create_index("ix_publication_reports_publication_id", t, ["publication_id"])


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)

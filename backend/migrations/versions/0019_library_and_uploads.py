"""Films, sounds, models, templates and brand kits in the library, previews, and large files that
arrive in pieces.

Revision ID: 0019
Revises: 0018
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

from migrations.helpers import link, org_table, stamp, text_col

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

OLD = "'image','vector','font','document','other'"
NEW = f"{OLD},'video','audio','model','light','look','template','part','kit'"


def _kinds(allowed: str) -> None:
    op.drop_constraint(op.f("ck_resources_kind"), "resources")
    op.create_check_constraint(op.f("ck_resources_kind"), "resources", f"kind IN ({allowed})")


def upgrade() -> None:
    _kinds(NEW)
    op.add_column("resources", sa.Column("seconds", sa.Double(), nullable=True))
    op.add_column("resources", sa.Column("preview_blob_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_resources_preview_blob_id_blobs",
        "resources",
        "blobs",
        ["preview_blob_id"],
        ["id"],
        ondelete="SET NULL",
    )
    t = "uploads"
    org_table(
        t,
        *link(t, "user_id", "users"),
        text_col("name", 200),
        sa.Column("bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("received", pg.ARRAY(sa.Integer()), nullable=False, server_default="{}"),
        stamp("expires_at", nullable=False),
    )
    op.create_index("ix_uploads_expires_at", t, ["expires_at"])


def downgrade() -> None:
    op.drop_table("uploads")
    op.drop_constraint("fk_resources_preview_blob_id_blobs", "resources")
    op.drop_column("resources", "preview_blob_id")
    op.drop_column("resources", "seconds")
    op.execute(f"UPDATE resources SET kind = 'other' WHERE kind NOT IN ({OLD})")  # noqa: S608
    _kinds(OLD)

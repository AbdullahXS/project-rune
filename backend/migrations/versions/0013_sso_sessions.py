"""Which organisation's single sign-on issued a session, so it can be limited to it.

Revision ID: 0013
Revises: 0012
"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("refresh_tokens", sa.Column("sso_org_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_refresh_tokens_sso_org_id_organisations",
        "refresh_tokens",
        "organisations",
        ["sso_org_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    # Single sign-on sessions must not outlive the column that limits them.
    op.execute("DELETE FROM refresh_tokens WHERE sso_org_id IS NOT NULL")
    op.drop_constraint("fk_refresh_tokens_sso_org_id_organisations", "refresh_tokens")
    op.drop_column("refresh_tokens", "sso_org_id")

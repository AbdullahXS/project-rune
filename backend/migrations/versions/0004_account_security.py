"""email tokens, TOTP MFA, recovery codes, account erasure marker

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa
from alembic import op

from migrations.helpers import created, fk, pk, ref, stamp, text_col

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", stamp("deleted_at"))

    t = "email_tokens"
    op.create_table(
        t,
        *pk(t),
        ref("user_id"),
        fk(t, "user_id", "users"),
        text_col("kind", 16),
        text_col("token_hash", 64),
        stamp("expires_at", False),
        stamp("used_at"),
        created(),
        sa.UniqueConstraint("token_hash", name="uq_email_tokens_token_hash"),
    )
    op.create_index("ix_email_tokens_user_id", t, ["user_id"])

    t = "user_mfa"
    op.create_table(
        t,
        ref("user_id"),
        fk(t, "user_id", "users"),
        text_col("secret_encrypted"),
        stamp("enabled_at"),
        sa.Column("last_step", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("failed_count", sa.Integer(), server_default="0", nullable=False),
        stamp("locked_until"),
        created(),
        sa.PrimaryKeyConstraint("user_id", name="pk_user_mfa"),
    )

    t = "recovery_codes"
    op.create_table(
        t,
        *pk(t),
        ref("user_id"),
        fk(t, "user_id", "users"),
        text_col("code_hash", 64),
        stamp("used_at"),
        created(),
    )
    op.create_index("ix_recovery_codes_user_id", t, ["user_id"])


def downgrade() -> None:
    for table in ("recovery_codes", "user_mfa", "email_tokens"):
        op.drop_table(table)
    op.drop_column("users", "deleted_at")

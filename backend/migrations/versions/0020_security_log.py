"""Closed sign-ups, a security log for owners, and recent sign-ins for each person.

Revision ID: 0020
Revises: 0019
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

from migrations.helpers import CLOCK, created, fk, link, org_table, pk, ref, text_col

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("confirm_required", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    t = "security_log"
    org_table(
        t,
        *link(t, "actor_id", "users", True, "SET NULL"),
        text_col("kind", 60),
        text_col("object_type", 30),
        ref("object_id", True),
        sa.Column("meta", pg.JSONB(), nullable=False, server_default="{}"),
        created_default=CLOCK,
    )
    # Nobody working inside an organisation can change or remove what the log says.
    op.execute(f"REVOKE UPDATE, DELETE ON {t} FROM rune_app")
    op.create_index("ix_security_log_org_created", t, ["org_id", sa.text("created_at DESC")])

    t = "sign_ins"  # a person's own: no organisation may read it, so rune_app gets no grant
    op.create_table(
        t,
        *pk(t),
        ref("user_id"),
        fk(t, "user_id", "users"),
        sa.Column("ok", sa.Boolean(), nullable=False),
        text_col("method", 20),
        sa.Column("user_agent", sa.Text(), nullable=True),
        text_col("network", 60, ""),
        created(CLOCK),
    )
    op.create_index("ix_sign_ins_user_created", t, ["user_id", sa.text("created_at DESC")])


def downgrade() -> None:
    op.drop_table("sign_ins")
    op.drop_table("security_log")
    op.drop_column("users", "confirm_required")

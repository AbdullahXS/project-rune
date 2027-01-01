"""Browsers that show notices while Rune is closed.

Revision ID: 0031
Revises: 0030
"""

import sqlalchemy as sa
from alembic import op

from migrations.helpers import created, fk, pk, ref, text_col

revision = "0031"
down_revision = "0030"
branch_labels = None
depends_on = None

TABLE = "push_devices"


def upgrade() -> None:
    # A person's own: no organisation may read it, so rune_app gets no grant.
    op.create_table(
        TABLE,
        *pk(TABLE),
        ref("user_id"),
        fk(TABLE, "user_id", "users"),
        ref("session_id"),  # refresh_tokens.family_id, which is not unique there
        text_col("endpoint"),
        text_col("p256dh", 120),
        text_col("auth", 40),
        created(),
        sa.UniqueConstraint("endpoint", name=f"uq_{TABLE}_endpoint"),
    )
    op.create_index(f"ix_{TABLE}_user_id", TABLE, ["user_id"])
    op.create_index(f"ix_{TABLE}_session_id", TABLE, ["session_id"])


def downgrade() -> None:
    op.drop_table(TABLE)

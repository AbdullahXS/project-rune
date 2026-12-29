"""Play tickets: a player asks for a film with an address that works for a short time.

Revision ID: 0023
Revises: 0022
"""

import sqlalchemy as sa
from alembic import op

from migrations.helpers import link, org_table, stamp, text_col

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    t = "play_tickets"
    org_table(
        t,
        text_col("token_hash", 64),
        *link(t, "film_id", "review_films"),
        # The round it is watched in: a film of an earlier round is seen through a later one.
        *link(t, "review_id", "reviews"),
        *link(t, "link_id", "share_links", True),
        *link(t, "user_id", "users", True),
        stamp("expires_at", False),
        sa.UniqueConstraint("token_hash", name="uq_play_tickets_token_hash"),
        sa.CheckConstraint(
            "(link_id IS NULL) <> (user_id IS NULL)", name=op.f("ck_play_tickets_holder")
        ),
    )
    op.create_index("ix_play_tickets_expires_at", t, ["expires_at"])


def downgrade() -> None:
    op.drop_table("play_tickets")

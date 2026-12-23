"""subscriptions and processed billing events

Revision ID: 0012
Revises: 0011
"""

import sqlalchemy as sa
from alembic import op

from migrations.helpers import NOW, org_table, stamp, text_col

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    org_table(
        "subscriptions",
        sa.Column("plan", sa.String(20), nullable=False),
        sa.Column("status", sa.String(30), nullable=False),
        text_col("customer_id", default=""),
        text_col("subscription_id", default=""),
        stamp("current_period_end"),
        stamp("grace_until"),
        sa.Column("last_event_at", sa.BigInteger, nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=NOW),
        sa.UniqueConstraint("org_id", name="uq_subscriptions_org"),
    )
    # Global: event ids already handled. System role only.
    op.create_table(
        "billing_events",
        sa.Column("id", sa.String(100), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=NOW),
    )


def downgrade() -> None:
    op.drop_table("billing_events")
    op.drop_table("subscriptions")

"""API keys, idempotency, webhooks, integrations, single sign-on, extensions, rate windows

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

from migrations.helpers import NOW, link, org_table, ref, stamp, text_col

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def _json(name: str, empty: str = "{}"):
    return sa.Column(name, pg.JSONB, nullable=False, server_default=sa.text(f"'{empty}'::jsonb"))


def upgrade() -> None:
    t = "api_keys"
    org_table(
        t,
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("prefix", sa.String(16), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        _json("scopes", "[]"),
        sa.Column("workspace_ids", pg.JSONB),
        sa.Column("creator_role", sa.String(20), nullable=False),
        *link(t, "created_by", "users"),
        stamp("expires_at"),
        stamp("last_used_at"),
        stamp("revoked_at"),
    )
    t = "idempotency_keys"
    org_table(
        t,
        ref("principal_id", False),
        sa.Column("key", sa.String(200), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.Integer),
        sa.Column("response", pg.JSONB),
        sa.UniqueConstraint("org_id", "principal_id", "key", name="uq_idempotency_keys_key"),
    )
    t = "webhook_endpoints"
    org_table(
        t,
        sa.Column("url", sa.String(2000), nullable=False),
        text_col("description", default=""),
        _json("events", "[]"),
        sa.Column("secret", sa.Text, nullable=False),
        sa.Column("previous_secret", sa.Text),
        stamp("previous_expires_at"),
        sa.Column("active", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("failures", sa.Integer, nullable=False, server_default="0"),
        text_col("disabled_reason", default=""),
        *link(t, "created_by", "users", True, "SET NULL"),
    )
    t = "webhook_deliveries"
    org_table(
        t,
        *link(t, "endpoint_id", "webhook_endpoints"),
        sa.Column("event", sa.String(60), nullable=False),
        _json("payload"),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("response_status", sa.Integer),
        text_col("response_excerpt", default=""),
        text_col("error", default=""),
        stamp("delivered_at"),
    )
    op.create_index("ix_webhook_deliveries_endpoint", t, ["endpoint_id", "created_at"])
    t = "integrations"
    org_table(
        t,
        sa.Column("kind", sa.String(20), nullable=False),
        _json("config"),
        sa.Column("secret", sa.Text),
        _json("events", "[]"),
        sa.Column("enabled", sa.Boolean, nullable=False, server_default=sa.true()),
        stamp("last_success_at"),
        text_col("last_error", default=""),
        *link(t, "created_by", "users", True, "SET NULL"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=NOW),
        sa.UniqueConstraint("org_id", "kind", name="uq_integrations_org_kind"),
    )
    t = "sso_identities"
    org_table(
        t,
        sa.Column("issuer", sa.String(500), nullable=False),
        sa.Column("subject", sa.String(255), nullable=False),
        *link(t, "user_id", "users"),
        sa.UniqueConstraint("org_id", "issuer", "subject", name="uq_sso_identities_subject"),
    )
    t = "oidc_states"
    org_table(
        t,
        sa.Column("state_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("nonce", sa.String(64), nullable=False),
        sa.Column("verifier", sa.Text, nullable=False),
        *link(t, "link_user_id", "users", True),
        stamp("expires_at", False),
    )
    t = "extension_installs"
    org_table(
        t,
        sa.Column("extension_id", sa.String(100), nullable=False),
        sa.Column("version", sa.String(40), nullable=False),
        _json("permissions", "[]"),
        sa.Column("enabled", sa.Boolean, nullable=False, server_default=sa.true()),
        _json("config"),
        sa.Column("secrets", sa.Text),
        *link(t, "installed_by", "users", True, "SET NULL"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=NOW),
        sa.UniqueConstraint("org_id", "extension_id", name="uq_extension_installs_extension"),
    )
    # Shared request counters. Global, and only touched by the system role.
    op.execute(
        "CREATE UNLOGGED TABLE rate_windows ("
        "key varchar(200) NOT NULL, window_start bigint NOT NULL, hits integer NOT NULL, "
        "CONSTRAINT pk_rate_windows PRIMARY KEY (key, window_start))"
    )


def downgrade() -> None:
    for table in (
        "rate_windows",
        "extension_installs",
        "oidc_states",
        "sso_identities",
        "integrations",
        "webhook_deliveries",
        "webhook_endpoints",
        "idempotency_keys",
        "api_keys",
    ):
        op.drop_table(table)

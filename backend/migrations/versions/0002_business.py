"""organisations, people, clients, workspaces; projects gain org_id/workspace_id

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from migrations.helpers import created, fk, pk, ref, stamp, text_col

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def _org(table: str) -> list:
    return [ref("org_id"), fk(table, "org_id", "organisations")]


def upgrade() -> None:
    t = "organisations"
    op.create_table(
        t,
        *pk(t),
        text_col("name", 200),
        text_col("slug", 80),
        text_col("kind", 20),
        sa.Column("profile", postgresql.JSONB(), server_default="{}", nullable=False),
        ref("created_by", True),
        fk(t, "created_by", "users", "SET NULL"),
        created(),
        stamp("deleted_at"),
        sa.UniqueConstraint("slug", name="uq_organisations_slug"),
        sa.CheckConstraint(
            "kind IN ('business','agency','department')", name=op.f("ck_organisations_kind")
        ),
    )

    t = "memberships"
    op.create_table(
        t,
        *pk(t),
        *_org(t),
        ref("user_id"),
        fk(t, "user_id", "users"),
        text_col("role", 16),
        text_col("status", 16, "active"),
        created(),
        sa.UniqueConstraint("org_id", "user_id", name="uq_memberships_org_user"),
        sa.CheckConstraint(
            "role IN ('owner','admin','manager','creator','viewer','guest')",
            name=op.f("ck_memberships_role"),
        ),
        sa.CheckConstraint("status IN ('active','suspended')", name=op.f("ck_memberships_status")),
    )
    op.create_index("ix_memberships_org_id", t, ["org_id"])
    op.create_index("ix_memberships_user_id", t, ["user_id"])

    t = "invitations"
    op.create_table(
        t,
        *pk(t),
        *_org(t),
        text_col("email", 320),
        text_col("role", 16),
        text_col("token_hash", 64),
        sa.Column(
            "workspace_ids",
            postgresql.ARRAY(postgresql.UUID(as_uuid=True)),
            server_default="{}",
            nullable=False,
        ),
        text_col("workspace_level", 8, "view"),
        stamp("expires_at", False),
        stamp("accepted_at"),
        stamp("revoked_at"),
        ref("invited_by"),
        fk(t, "invited_by", "users"),
        created(),
        sa.UniqueConstraint("token_hash", name="uq_invitations_token_hash"),
    )
    op.create_index("ix_invitations_org_id", t, ["org_id"])
    op.create_index("ix_invitations_invited_by", t, ["invited_by"])

    t = "teams"
    op.create_table(
        t,
        *pk(t),
        *_org(t),
        text_col("name", 120),
        text_col("department", 120, ""),
        created(),
        sa.UniqueConstraint("org_id", "name", name="uq_teams_org_name"),
    )
    op.create_index("ix_teams_org_id", t, ["org_id"])

    t = "team_members"
    op.create_table(
        t,
        *pk(t),
        *_org(t),
        ref("team_id"),
        fk(t, "team_id", "teams"),
        ref("user_id"),
        fk(t, "user_id", "users"),
        created(),
        sa.UniqueConstraint("team_id", "user_id", name="uq_team_members_team_user"),
    )
    op.create_index("ix_team_members_org_id", t, ["org_id"])
    op.create_index("ix_team_members_user_id", t, ["user_id"])

    t = "clients"
    op.create_table(
        t,
        *pk(t),
        *_org(t),
        text_col("name", 200),
        text_col("status", 16, "active"),
        text_col("contact_name", 200, ""),
        text_col("contact_email", 320, ""),
        text_col("notes", None, ""),
        created(),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("status IN ('active','archived')", name=op.f("ck_clients_status")),
    )
    op.create_index("ix_clients_org_id", t, ["org_id"])

    t = "workspaces"
    op.create_table(
        t,
        *pk(t),
        *_org(t),
        ref("client_id", True),
        fk(t, "client_id", "clients"),
        text_col("name", 200),
        sa.Column("restricted", sa.Boolean(), server_default="false", nullable=False),
        stamp("archived_at"),
        created(),
    )
    op.create_index("ix_workspaces_org_id", t, ["org_id"])
    op.create_index("ix_workspaces_client_id", t, ["client_id"])

    t = "workspace_grants"
    op.create_table(
        t,
        *pk(t),
        *_org(t),
        ref("workspace_id"),
        fk(t, "workspace_id", "workspaces"),
        ref("user_id"),
        fk(t, "user_id", "users"),
        text_col("level", 8),
        created(),
        sa.UniqueConstraint("workspace_id", "user_id", name="uq_workspace_grants_workspace_user"),
        sa.CheckConstraint(
            "level IN ('view','comment','edit')", name=op.f("ck_workspace_grants_level")
        ),
    )
    op.create_index("ix_workspace_grants_org_id", t, ["org_id"])
    op.create_index("ix_workspace_grants_user_id", t, ["user_id"])

    op.add_column("projects", ref("org_id", True))
    op.add_column("projects", ref("workspace_id", True))
    op.create_foreign_key(
        "fk_projects_org_id_organisations",
        "projects",
        "organisations",
        ["org_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_foreign_key(
        "fk_projects_workspace_id_workspaces",
        "projects",
        "workspaces",
        ["workspace_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_check_constraint(
        op.f("ck_projects_org_workspace"), "projects", "(org_id IS NULL) = (workspace_id IS NULL)"
    )
    op.create_index("ix_projects_org_updated", "projects", ["org_id", sa.text("updated_at DESC")])


def downgrade() -> None:
    op.execute("DELETE FROM projects WHERE org_id IS NOT NULL")
    op.drop_index("ix_projects_org_updated", "projects")
    op.drop_constraint(op.f("ck_projects_org_workspace"), "projects")
    op.drop_column("projects", "workspace_id")
    op.drop_column("projects", "org_id")
    for table in (
        "workspace_grants",
        "workspaces",
        "clients",
        "team_members",
        "teams",
        "invitations",
        "memberships",
        "organisations",
    ):
        op.drop_table(table)

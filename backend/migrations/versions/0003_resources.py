"""blobs, project assets and the resource library

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from migrations.helpers import created, fk, pk, ref, stamp, text_col

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def _ref(
    table: str, column: str, target: str, nullable: bool = False, ondelete: str = "CASCADE"
) -> list:
    return [ref(column, nullable), fk(table, column, target, ondelete)]


def upgrade() -> None:
    t = "blobs"
    op.create_table(
        t,
        *pk(t),
        *_ref(t, "org_id", "organisations", True),
        *_ref(t, "user_id", "users", True),
        text_col("sha256", 64),
        text_col("mime", 100),
        sa.Column("bytes", sa.BigInteger(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        text_col("storage_key", 256),
        sa.Column("thumb_key", sa.String(256), nullable=True),
        created(),
        sa.CheckConstraint(
            "(org_id IS NULL) <> (user_id IS NULL)", name=op.f("ck_blobs_one_tenant")
        ),
    )
    for column in ("org_id", "user_id"):
        name = "uq_blobs_org_sha" if column == "org_id" else "uq_blobs_user_sha"
        op.create_index(
            name,
            t,
            [column, "sha256"],
            unique=True,
            postgresql_where=sa.text(f"{column} IS NOT NULL"),
        )

    t = "project_assets"
    op.create_table(
        t,
        *pk(t),
        *_ref(t, "org_id", "organisations", True),
        *_ref(t, "project_id", "projects"),
        *_ref(t, "blob_id", "blobs"),
        created(),
        sa.UniqueConstraint("project_id", "blob_id", name="uq_project_assets_project_blob"),
    )
    op.create_index("ix_project_assets_org_id", t, ["org_id"])
    op.create_index("ix_project_assets_blob_id", t, ["blob_id"])

    t = "resource_folders"
    op.create_table(
        t,
        *pk(t),
        *_ref(t, "org_id", "organisations"),
        *_ref(t, "workspace_id", "workspaces", True),
        *_ref(t, "parent_id", "resource_folders", True),
        text_col("name", 200),
        created(),
    )
    op.create_index("ix_resource_folders_org_id", t, ["org_id"])

    t = "resources"
    op.create_table(
        t,
        *pk(t),
        *_ref(t, "org_id", "organisations"),
        *_ref(t, "workspace_id", "workspaces", True),
        *_ref(t, "folder_id", "resource_folders", True, "SET NULL"),
        *_ref(t, "blob_id", "blobs"),
        text_col("name", 200),
        text_col("kind", 16),
        sa.Column("tags", postgresql.ARRAY(sa.String(50)), server_default="{}", nullable=False),
        text_col("description", None, ""),
        text_col("license", 200, ""),
        text_col("source_url", 2000, ""),
        *_ref(t, "owner_id", "users", True, "SET NULL"),
        created(),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        stamp("deleted_at"),
        sa.CheckConstraint(
            "kind IN ('image','vector','font','document','other')", name=op.f("ck_resources_kind")
        ),
    )
    op.create_index("ix_resources_org_id", t, ["org_id"])
    op.create_index("ix_resources_blob_id", t, ["blob_id"])
    op.create_index("ix_resources_org_created", t, ["org_id", "created_at", "id"])

    t = "collections"
    op.create_table(
        t,
        *pk(t),
        *_ref(t, "org_id", "organisations"),
        *_ref(t, "workspace_id", "workspaces", True),
        text_col("name", 200),
        text_col("description", None, ""),
        created(),
    )
    op.create_index("ix_collections_org_id", t, ["org_id"])

    t = "collection_items"
    op.create_table(
        t,
        *pk(t),
        *_ref(t, "org_id", "organisations"),
        *_ref(t, "collection_id", "collections"),
        *_ref(t, "resource_id", "resources"),
        created(),
        sa.UniqueConstraint("collection_id", "resource_id", name="uq_collection_items_pair"),
    )
    op.create_index("ix_collection_items_org_id", t, ["org_id"])
    op.create_index("ix_collection_items_resource_id", t, ["resource_id"])

    t = "resource_usages"
    op.create_table(
        t,
        *pk(t),
        *_ref(t, "org_id", "organisations"),
        *_ref(t, "resource_id", "resources"),
        *_ref(t, "project_id", "projects"),
        created(),
        sa.UniqueConstraint("resource_id", "project_id", name="uq_resource_usages_pair"),
    )
    op.create_index("ix_resource_usages_org_id", t, ["org_id"])
    op.create_index("ix_resource_usages_project_id", t, ["project_id"])


def downgrade() -> None:
    for table in (
        "resource_usages",
        "collection_items",
        "collections",
        "resources",
        "resource_folders",
        "project_assets",
        "blobs",
    ):
        op.drop_table(table)

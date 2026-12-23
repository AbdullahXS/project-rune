"""role rune_app and row-level security on every tenant table (ADR-0016 item 6)

Organisation requests run `SET LOCAL ROLE rune_app` + `set_config('app.org_id', ...)`. The login
role (personal projects, cross-org lookups, the worker) passes the policies; rune_app only ever
sees rows of the organisation named in app.org_id. Every new table with org_id must be added here
by its own migration (a test enforces it).

Revision ID: 0006
Revises: 0005
"""

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

ORG_TABLES = (
    "memberships",
    "invitations",
    "teams",
    "team_members",
    "clients",
    "workspaces",
    "workspace_grants",
    "projects",
    "blobs",
    "project_assets",
    "resource_folders",
    "resources",
    "collections",
    "collection_items",
    "resource_usages",
    "activity",
    "notifications",
)
ORG = "nullif(current_setting('app.org_id', true), '')::uuid"


def _enable(table: str, predicate: str) -> None:
    expr = f"current_user <> 'rune_app' OR {predicate}"
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({expr}) WITH CHECK ({expr})")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO rune_app")


def upgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rune_app') THEN
                CREATE ROLE rune_app NOLOGIN;
            END IF;
        EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
        END $$
        """
    )
    # The login role must be able to SET ROLE rune_app. If it may not grant that to itself,
    # a database administrator must have run `GRANT rune_app TO <login role>` already.
    op.execute(
        """
        DO $$ BEGIN
            GRANT rune_app TO CURRENT_USER;
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END $$
        """
    )
    op.execute("SET LOCAL ROLE rune_app")  # fail the migration now rather than at request time
    op.execute("RESET ROLE")
    op.execute("GRANT USAGE ON SCHEMA public TO rune_app")
    # Column-level: never password hashes.
    op.execute(
        "GRANT SELECT (id, email, display_name, created_at, email_verified_at, deleted_at) "
        "ON users TO rune_app"
    )
    op.execute("GRANT SELECT, INSERT ON jobs_queue TO rune_app")

    _enable("organisations", f"id = {ORG}")
    for table in ORG_TABLES:
        _enable(table, f"org_id = {ORG}")
    # No org_id of its own: visible only when the parent project is (projects' policy applies).
    _enable(
        "project_snapshots",
        "EXISTS (SELECT 1 FROM projects p WHERE p.id = project_snapshots.project_id)",
    )


def downgrade() -> None:
    for table in ("organisations", *ORG_TABLES, "project_snapshots"):
        op.execute(f"DROP POLICY IF EXISTS tenant_isolation ON {table}")
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM rune_app")
    op.execute("REVOKE ALL ON jobs_queue FROM rune_app")
    op.execute(
        "REVOKE SELECT (id, email, display_name, created_at, email_verified_at, deleted_at) "
        "ON users FROM rune_app"
    )
    op.execute("REVOKE USAGE ON SCHEMA public FROM rune_app")

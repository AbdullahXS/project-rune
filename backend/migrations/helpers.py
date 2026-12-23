"""Small column helpers shared by the hand-written migrations."""

import sqlalchemy as sa
from alembic import op

NOW = sa.text("now()")
CLOCK = sa.text("clock_timestamp()")


def pk(table: str) -> list:
    return [
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=f"pk_{table}"),
    ]


def created(default=NOW) -> sa.Column:
    return sa.Column(
        "created_at", sa.DateTime(timezone=True), server_default=default, nullable=False
    )


def stamp(name: str, nullable: bool = True) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def fk(table: str, column: str, target: str, ondelete: str = "CASCADE") -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column], [f"{target}.id"], name=f"fk_{table}_{column}_{target}", ondelete=ondelete
    )


def ref(name: str, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.Uuid(), nullable=nullable)


def text_col(name: str, length: int | None = None, default: str | None = None) -> sa.Column:
    kind = sa.String(length) if length else sa.Text()
    return sa.Column(name, kind, nullable=False, server_default=default)


ORG = "nullif(current_setting('app.org_id', true), '')::uuid"


def org_table(table: str, *columns: sa.schema.SchemaItem, created_default=NOW) -> None:
    """A tenant table: id, org_id (indexed), created_at, RLS policy and grants (ADR-0016)."""
    op.create_table(
        table,
        *pk(table),
        ref("org_id"),
        fk(table, "org_id", "organisations"),
        *columns,
        created(created_default),
    )
    op.create_index(f"ix_{table}_org_id", table, ["org_id"])
    expr = f"current_user <> 'rune_app' OR org_id = {ORG}"
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({expr}) WITH CHECK ({expr})")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO rune_app")


def link(table: str, column: str, target: str, nullable: bool = False, ondelete: str = "CASCADE"):
    """A foreign-key column with its constraint."""
    return [ref(column, nullable), fk(table, column, target, ondelete)]

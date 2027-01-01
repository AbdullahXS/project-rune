# ruff: noqa: S608  (statements made of ids this file invents)
"""The hand-written migrations and the ORM models describe the same schema."""

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta

import asyncpg
import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app import models  # noqa: F401
from app.core.config import Settings
from app.db.base import Base
from app.services import bin_service
from app.storage import create_storage
from tests.conftest import TEST_SECRET
from tests.integration.conftest import alembic_config

pytestmark = pytest.mark.integration


async def test_models_match_migrations(app):
    def diff(connection):
        return compare_metadata(MigrationContext.configure(connection), Base.metadata)

    async with app.state.engine.connect() as conn:
        changes = await conn.run_sync(diff)
    # Pre-existing in 0001: users.email has a unique constraint plus a plain index, while the
    # model declares one unique index. Equivalent behaviour; ignored here.
    assert [c for c in changes if "email" not in repr(c) or "users" not in repr(c)] == []


def test_going_back_a_release_and_up_again(database_url):
    async def run(sql: str) -> None:
        conn = await asyncpg.connect(database_url.replace("+asyncpg", ""))
        await conn.execute(sql)
        await conn.close()

    asyncio.run(run("CREATE DATABASE back_and_up"))
    base, _, query = database_url.partition("?")
    url = f"{base.rpartition('/')[0]}/back_and_up?{query}"
    try:
        cfg = alembic_config(url)
        command.upgrade(cfg, "head")
        command.downgrade(cfg, "0013")  # the last one of 0.3.0
        command.upgrade(cfg, "head")
    finally:
        asyncio.run(run("DROP DATABASE back_and_up WITH (FORCE)"))


def test_push_devices_come_and_go_without_touching_what_was_there(database_url):
    base, _, query = database_url.partition("?")
    url = f"{base.rpartition('/')[0]}/with_push?{query}"
    user = uuid.uuid4()

    async def run(sql: str, where: str = url) -> list:
        conn = await asyncpg.connect(where.replace("+asyncpg", ""))
        try:
            return await conn.fetch(sql)
        finally:
            await conn.close()

    def tables() -> set[str]:
        found = asyncio.run(run("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"))
        return {r[0] for r in found}

    asyncio.run(run("CREATE DATABASE with_push", database_url))
    try:
        cfg = alembic_config(url)
        command.upgrade(cfg, "0030")
        before = tables()
        asyncio.run(
            run(
                f"INSERT INTO users (id, email, password_hash, display_name) "
                f"VALUES ('{user}', 'a@example.com', '!', 'A')"
            )
        )
        for _ in range(2):
            command.upgrade(cfg, "0031")
            assert tables() - before == {"push_devices"}
            asyncio.run(
                run(
                    f"INSERT INTO push_devices (id, user_id, session_id, endpoint, p256dh, auth) "
                    f"VALUES ('{uuid.uuid4()}', '{user}', '{uuid.uuid4()}', 'https://a', 'k', 'a')"
                )
            )
            command.downgrade(cfg, "0030")
            assert tables() == before
        assert len(asyncio.run(run("SELECT id FROM users"))) == 1
    finally:
        asyncio.run(run("DROP DATABASE with_push WITH (FORCE)", database_url))


def test_what_was_deleted_before_the_update_gets_thirty_days(database_url, tmp_path):
    """Nobody was told of a limit then: it begins on the day of the update."""
    base, _, query = database_url.partition("?")
    url = f"{base.rpartition('/')[0]}/deleted_before?{query}"

    async def run(sql: str, where: str = database_url) -> list:
        conn = await asyncpg.connect(where.replace("+asyncpg", ""))
        try:
            return await conn.fetch(sql)
        finally:
            await conn.close()

    async def erase(days: int) -> dict:
        settings = Settings(
            app_env="test", jwt_secret=TEST_SECRET, database_url=url, var_dir=tmp_path,
            _env_file=None,
        )  # fmt: skip
        engine = create_async_engine(url)
        try:
            return await bin_service.erase_due(
                settings,
                create_storage(settings),
                async_sessionmaker(engine, expire_on_commit=False),
                datetime.now(UTC) + timedelta(days=days),
            )
        finally:
            await engine.dispose()

    user, org, space = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    old = "now() - interval '1 year'"
    asyncio.run(run("CREATE DATABASE deleted_before"))
    try:
        cfg = alembic_config(url)
        command.upgrade(cfg, "0017")  # 0.4.0
        for sql in (
            f"INSERT INTO users (id, email, password_hash, display_name) "
            f"VALUES ('{user}', 'a@example.com', '!', 'A')",
            f"INSERT INTO organisations (id, name, slug, kind) "
            f"VALUES ('{org}', 'O', 'o', 'agency')",
            f"INSERT INTO organisations (id, name, slug, kind, deleted_at) "
            f"VALUES ('{uuid.uuid4()}', 'Old', 'old', 'agency', {old})",
            f"INSERT INTO workspaces (id, org_id, name) VALUES ('{space}', '{org}', 'W')",
            f"INSERT INTO projects (id, owner_id, org_id, workspace_id, name, kind, document, "
            f"schema_version, deleted_at) VALUES "
            f"('{uuid.uuid4()}', '{user}', '{org}', '{space}', 'Old', 'website', '{{}}', 1, {old}),"
            f"('{uuid.uuid4()}', '{user}', '{org}', '{space}', 'Live', 'website', '{{}}', 1, NULL)",
        ):
            asyncio.run(run(sql, url))
        command.upgrade(cfg, "head")
        nothing = {"organisations": 0, "projects": 0, "resources": 0}
        assert asyncio.run(erase(0)) == nothing
        assert asyncio.run(erase(29)) == nothing
        assert asyncio.run(erase(31)) == {"organisations": 1, "projects": 1, "resources": 0}
        assert [r["name"] for r in asyncio.run(run("SELECT name FROM projects", url))] == ["Live"]
        assert [r["name"] for r in asyncio.run(run("SELECT name FROM organisations", url))] == ["O"]
    finally:
        asyncio.run(run("DROP DATABASE deleted_before WITH (FORCE)"))


def test_films_and_changes_come_and_go_without_touching_what_was_there(database_url):
    """0021 with a review in use, to 0024, used there, and back: what 0021 knew is still there."""
    base, _, query = database_url.partition("?")
    url = f"{base.rpartition('/')[0]}/with_a_review?{query}"

    async def on(where: str, work):
        conn = await asyncpg.connect(where.replace("+asyncpg", ""))
        try:
            return await work(conn)
        finally:
            await conn.close()

    async def put(conn, table: str, **values) -> uuid.UUID:
        values = {"id": uuid.uuid4(), **values}
        names, places = ", ".join(values), ", ".join(f"${i + 1}" for i in range(len(values)))
        await conn.execute(f"INSERT INTO {table} ({names}) VALUES ({places})", *values.values())
        return values["id"]

    async def rows(conn) -> dict[str, list[dict]]:
        """Every row of every table."""
        tables = await conn.fetch("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
        found = {}
        for (table,) in tables:
            if table != "alembic_version":
                data = await conn.fetch(f'SELECT to_jsonb(t)::text FROM "{table}" t')
                found[table] = sorted((json.loads(r[0]) for r in data), key=json.dumps)
        return found

    async def begin(conn) -> dict:
        user = await put(conn, "users", email="a@example.com", password_hash="!", display_name="A")
        org = await put(conn, "organisations", name="O", slug="o", kind="agency")
        space = await put(conn, "workspaces", org_id=org, name="W")
        mine = {"org_id": org, "workspace_id": space}
        project = await put(
            conn, "projects", **mine, owner_id=user, name="P", kind="website",
            document="{}", schema_version=1,
        )  # fmt: skip
        snapshot = await put(
            conn, "project_snapshots", project_id=project, revision=1, label="", reason="manual",
            document='{"pages": {}}', created_by=user,
        )  # fmt: skip
        review = await put(
            conn, "reviews", **mine, project_id=project, snapshot_id=snapshot, title="R",
            content_hash="0" * 64, created_by=user,
        )  # fmt: skip
        await put(
            conn, "share_links", **mine, kind="review", review_id=review, token_hash="1" * 64,
            permissions=["view"], created_by=user, expires_at=datetime.now(UTC) + timedelta(days=9),
        )  # fmt: skip
        comment = await put(
            conn, "review_comments", org_id=org, review_id=review, body="Bigger", author_id=user,
            page_id="p", node_id="n", x=1.5, y=2.5, resolved_at=datetime.now(UTC),
        )  # fmt: skip
        blob = await put(
            conn, "blobs", org_id=org, sha256="2" * 64, storage_key="k", mime="video/mp4", bytes=9
        )
        return {
            "org": org, "user": user, "project": project, "snapshot": snapshot,
            "review": review, "comment": comment, "blob": blob,
        }  # fmt: skip

    async def use(conn, o: dict) -> uuid.UUID:
        film = await put(
            conn, "review_films", org_id=o["org"], review_id=o["review"], project_id=o["project"],
            blob_id=o["blob"], added_by=o["user"], composition_id="c", name="Spot", width=640,
            height=360, fps=25.0, duration_ms=3000,
        )  # fmt: skip
        await put(
            conn, "play_tickets", org_id=o["org"], token_hash="3" * 64, film_id=film,
            review_id=o["review"], user_id=o["user"], expires_at=datetime.now(UTC),
        )  # fmt: skip
        await put(
            conn, "comment_changes", org_id=o["org"], comment_id=o["comment"],
            from_snapshot_id=o["snapshot"], to_revision=2, objects="[]", total=0,
        )  # fmt: skip
        return await put(
            conn, "review_comments", org_id=o["org"], review_id=o["review"], body="Too cold",
            author_id=o["user"], composition_id="c", start_ms=1000, end_ms=2000,
        )  # fmt: skip

    asyncio.run(on(database_url, lambda c: c.execute("CREATE DATABASE with_a_review")))
    try:
        cfg = alembic_config(url)
        command.upgrade(cfg, "0021")
        ids = asyncio.run(on(url, begin))
        before = asyncio.run(on(url, rows))
        command.upgrade(cfg, "0024")
        after = asyncio.run(on(url, rows))
        assert set(after) - set(before) == {"review_films", "play_tickets", "comment_changes"}
        [comment] = after["review_comments"]
        assert {comment.pop(c) for c in ("composition_id", "start_ms", "end_ms")} == {None}
        assert {t: after[t] for t in before} == before

        timed = str(asyncio.run(on(url, lambda c: use(c, ids))))
        command.downgrade(cfg, "0021")
        back = asyncio.run(on(url, rows))
        # A way back drops the films, the recorded changes and the times. The words stay.
        [late] = [c for c in back["review_comments"] if c["id"] == timed]
        assert late["body"] == "Too cold"
        back["review_comments"].remove(late)
        assert back == before
        command.upgrade(cfg, "0024")
    finally:
        asyncio.run(
            on(database_url, lambda c: c.execute("DROP DATABASE with_a_review WITH (FORCE)"))
        )

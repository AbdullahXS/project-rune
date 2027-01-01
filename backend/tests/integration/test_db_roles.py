# ruff: noqa: S608, S603  (statements and programs this file names itself)
"""The roles of the API and of the publishing server, on a database that asks for passwords."""

import asyncio
import os
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

import asyncpg
import pytest
from alembic import command

from app import db_roles
from app.embedded import asyncpg_url, create_with_password, pg_bin
from tests.integration.conftest import alembic_config

pytestmark = pytest.mark.integration

ORG, USER, PROJECT, SITE = (uuid.uuid4() for _ in range(4))
SHOWN, PRIVATE = uuid.uuid4(), uuid.uuid4()


@pytest.fixture(scope="module")
def server():
    """The address of its owner. Made the way the containers do: with a password for everybody."""
    pgserver = pytest.importorskip("pgserver")
    folder = Path(tempfile.gettempdir()) / f"rune-roles-{uuid.uuid4().hex}"
    folder.mkdir()
    try:
        password = create_with_password(folder / "pgdata")
        running = pgserver.get_server(folder / "pgdata", cleanup_mode="stop")
        url = asyncpg_url(running.get_uri()).replace("postgres:@", f"postgres:{password}@", 1)
        yield url
        running.cleanup()
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def on(url: str, *statements: str) -> list:
    async def run() -> list:
        conn = await asyncpg.connect(url.replace("+asyncpg", ""))
        try:
            async with conn.transaction():
                return [await conn.fetch(s) for s in statements][-1]
        finally:
            await conn.close()

    return asyncio.run(run())


def database(server: str, name: str) -> str:
    on_server = server.partition("?")
    asyncio.run(_plain(server, f"CREATE DATABASE {name}"))
    return f"{on_server[0].rpartition('/')[0]}/{name}{on_server[1]}{on_server[2]}"


async def _plain(url: str, statement: str) -> None:
    conn = await asyncpg.connect(url.replace("+asyncpg", ""))
    try:
        await conn.execute(statement)
    finally:
        await conn.close()


DATA = (
    f"INSERT INTO users (id, email, password_hash, display_name) VALUES ('{USER}', 'a@x.org', 'secret-hash', 'A')",  # noqa: E501
    f"INSERT INTO organisations (id, name, slug, kind) VALUES ('{ORG}', 'O', 'o', 'agency')",
    f"INSERT INTO workspaces (id, org_id, name) VALUES ('{ORG}', '{ORG}', 'W')",
    f"INSERT INTO projects (id, owner_id, org_id, workspace_id, name, kind, document, schema_version) "  # noqa: E501
    f"VALUES ('{PROJECT}', '{USER}', '{ORG}', '{ORG}', 'P', 'website', '{{}}', 1)",
    f"INSERT INTO publications (id, org_id, project_id, name, live_number) VALUES ('{SITE}', '{ORG}', '{PROJECT}', 'site', 1)",  # noqa: E501
    f"INSERT INTO publication_versions (id, org_id, publication_id, number, home, bytes) VALUES ('{SITE}', '{ORG}', '{SITE}', 1, 'index.html', 1)",  # noqa: E501
    f"INSERT INTO blobs (id, org_id, sha256, mime, bytes, storage_key) VALUES "
    f"('{SHOWN}', '{ORG}', '{'1' * 64}', 'text/html', 1, 'a'), ('{PRIVATE}', '{ORG}', '{'2' * 64}', 'image/png', 1, 'b')",  # noqa: E501
    f"INSERT INTO published_files (id, org_id, version_id, path, blob_id) VALUES ('{SITE}', '{ORG}', '{SITE}', 'index.html', '{SHOWN}')",  # noqa: E501
)
MESSAGE = (
    "INSERT INTO form_messages (id, org_id, publication_id, page, answers) "
    "VALUES (gen_random_uuid(), {org}, '{site}', 'p', '[[\"Name\", \"private words\"]]')"
)
JOB = "INSERT INTO jobs_queue (id, kind, payload) VALUES (gen_random_uuid(), '{}', '{{}}')"


@pytest.fixture(scope="module")
def updated(server, tmp_path_factory):
    """A server in use since before this version: its data, its one role, then the update."""
    url, folder = database(server, "in_use"), tmp_path_factory.mktemp("access")
    cfg = alembic_config(url)
    command.upgrade(cfg, "0030")
    on(url, *DATA)
    command.upgrade(cfg, "head")
    asyncio.run(db_roles.apply(url, folder))
    return {
        "owner": url,
        "folder": folder,
        "api": (folder / "api/database_url").read_text("utf-8"),
        "publish": (folder / "publish/database_url").read_text("utf-8"),
    }


def refused(url: str, statement: str, kind=asyncpg.InsufficientPrivilegeError) -> None:
    with pytest.raises(kind):
        on(url, statement)


def test_the_api_works_with_everything_and_owns_nothing(updated):
    api = updated["api"]
    strong = "SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb AS s FROM pg_roles WHERE rolname = current_user"  # noqa: E501
    assert on(api, strong)[0]["s"] is False
    assert on(api, "SELECT name FROM projects")[0]["name"] == "P"
    on(api, "UPDATE projects SET name = 'P'", "DELETE FROM jobs_queue", JOB.format("email.send"))
    for statement in (
        "CREATE TABLE mine (id int)",
        "DROP TABLE projects",
        "ALTER TABLE projects DISABLE ROW LEVEL SECURITY",
        "DROP POLICY tenant_isolation ON projects",
        "UPDATE alembic_version SET version_num = '0'",
        "COPY (SELECT 1) TO PROGRAM 'cmd'",
        "SELECT pg_read_file('PG_VERSION')",
        "SET ROLE postgres",
    ):
        refused(api, statement)


def test_row_security_holds_for_the_api(updated):
    tenant = ("SET LOCAL ROLE rune_app", "SELECT set_config('app.org_id', '{}', true)")
    of = lambda org: (tenant[0], tenant[1].format(org), "SELECT id FROM projects")  # noqa: E731
    assert len(on(updated["api"], *of(ORG))) == 1
    assert on(updated["api"], *of(uuid.uuid4())) == []


def test_the_publishing_server_reads_what_is_published_and_nothing_else(updated):
    publish = updated["publish"]
    assert [r["id"] for r in on(publish, "SELECT * FROM blobs")] == [SHOWN]
    assert len(on(publish, "SELECT * FROM published_files")) == 1
    assert len(on(publish, "SELECT id, owner_id, org_id, deleted_at FROM projects")) == 1
    for statement in (
        "SELECT document FROM projects",
        "SELECT name FROM projects",
        "SELECT email FROM users",
        "SELECT password_hash FROM users",
        "SELECT name FROM organisations",
        "SELECT * FROM share_links",
        "SELECT * FROM refresh_tokens",
        "SELECT * FROM memberships",
        "SELECT * FROM integrations",
        "SELECT * FROM jobs_queue",
        "SELECT * FROM rate_windows",
        "SELECT * FROM sign_in_waits",
        "UPDATE publications SET live_number = 2",
        "UPDATE publication_versions SET home = 'x'",
        "DELETE FROM published_files",
        "INSERT INTO blobs (id, org_id, sha256, mime, bytes, storage_key) SELECT id, org_id, sha256, mime, bytes, storage_key FROM blobs",  # noqa: E501
        "SET ROLE rune_app",
        "SET ROLE rune_api",
        "CREATE TABLE mine (id int)",
    ):
        refused(publish, statement)


def test_the_publishing_server_leaves_messages_and_cannot_read_them(updated):
    publish = updated["publish"]
    on(publish, MESSAGE.format(org=f"'{ORG}'", site=SITE))
    assert on(publish, "SELECT count(id) AS n FROM form_messages")[0]["n"] == 1
    refused(publish, "SELECT answers FROM form_messages")
    refused(publish, "DELETE FROM form_messages")
    refused(publish, MESSAGE.format(org="NULL", site=SITE))  # not as somebody else's
    on(publish, JOB.format("visitors.tell"))
    for kind in ("email.send", "account.password_reset", "webhook.send"):
        refused(publish, JOB.format(kind))


def test_every_table_of_the_app_is_open_to_the_api_and_the_list_for_publishing_is_exact(updated):
    """Whoever adds a table need not think of the API. Whoever gives the publishing server more
    has to change this test."""
    missing = on(
        updated["owner"],
        "SELECT c.relname, r.name FROM pg_class c, "
        "unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS r(name) "
        "WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') "
        "AND c.relname <> 'alembic_version' AND NOT has_table_privilege('rune_api', c.oid, r.name)",
    )
    assert missing == []
    found = on(
        updated["owner"],
        "SELECT DISTINCT table_name, privilege_type FROM information_schema.column_privileges "
        "WHERE grantee = 'rune_publish' AND privilege_type <> 'SELECT' ORDER BY 1, 2",
    )
    assert [tuple(r) for r in found] == [
        ("form_messages", "INSERT"),
        ("jobs_queue", "INSERT"),
        ("publication_reports", "INSERT"),
        ("visit_counts", "INSERT"),
        ("visit_counts", "UPDATE"),
    ]


def test_again_changes_nothing_and_a_lost_volume_is_made_good(updated):
    before = updated["api"], updated["publish"]
    secret = (updated["folder"] / "publish/jwt_secret").read_text("utf-8")
    asyncio.run(db_roles.apply(updated["owner"], updated["folder"]))
    assert (updated["folder"] / "api/database_url").read_text("utf-8") == before[0]
    assert (updated["folder"] / "publish/jwt_secret").read_text("utf-8") == secret
    on(before[0], "SELECT 1")

    shutil.rmtree(updated["folder"] / "api")
    asyncio.run(db_roles.apply(updated["owner"], updated["folder"]))
    fresh = (updated["folder"] / "api/database_url").read_text("utf-8")
    assert fresh != before[0]
    on(fresh, "SELECT 1")
    refused(before[0], "SELECT 1", asyncpg.InvalidPasswordError)
    updated["api"] = fresh
    # The password is written down nowhere but there.
    password = fresh.split(":")[2].split("@")[0]
    assert password not in str(on(updated["owner"], "SELECT rolpassword FROM pg_authid"))


def test_a_role_that_is_too_strong_is_not_used(server, tmp_path):
    url = database(server, "too_strong")
    command.upgrade(alembic_config(url), "head")
    on(url, "ALTER ROLE rune_publish CREATEROLE")
    try:
        with pytest.raises(SystemExit, match="more rights"):
            asyncio.run(db_roles.apply(url, tmp_path))
    finally:
        on(url, "ALTER ROLE rune_publish NOCREATEROLE")


def test_an_owner_who_may_not_make_roles_is_told_what_to_do(server, tmp_path, monkeypatch, capsys):
    url = database(server, "managed")
    on(url, "CREATE ROLE plain LOGIN PASSWORD 'plain-password'")
    monkeypatch.setenv(
        "DATABASE_URL", f"postgresql+asyncpg://plain:plain-password@{url.rpartition('@')[2]}"
    )
    monkeypatch.setenv("ACCESS_DIR", str(tmp_path))
    assert db_roles.main() == 1
    told = capsys.readouterr().err
    assert "CREATE ROLE rune_api" in told and "plain-password" not in told


def test_a_backup_comes_back_with_roles_and_rights(updated, server, tmp_path):
    """The two steps of infrastructure/scripts, with its statements, then `migrate`."""
    dump = tmp_path / "rune.dump"
    plain = updated["owner"].replace("+asyncpg", "")
    suffix = ".exe" if os.name == "nt" else ""
    program = lambda name: str(pg_bin() / f"{name}{suffix}")  # noqa: E731
    subprocess.run(
        [program("pg_dump"), "--format=custom", "--no-owner", f"--file={dump}", plain], check=True
    )
    copy = database(server, "restored")
    subprocess.run(
        [program("pg_restore"), "--no-owner", "--exit-on-error", "--single-transaction",
         f"--dbname={copy.replace('+asyncpg', '')}", str(dump)], check=True,
    )  # fmt: skip
    asyncio.run(db_roles.apply(copy, updated["folder"]))
    api = updated["api"].replace("/in_use", "/restored")
    publish = updated["publish"].replace("/in_use", "/restored")
    assert on(api, "SELECT name FROM projects")[0]["name"] == "P"
    assert [r["id"] for r in on(publish, "SELECT * FROM blobs")] == [SHOWN]
    refused(publish, "SELECT document FROM projects")

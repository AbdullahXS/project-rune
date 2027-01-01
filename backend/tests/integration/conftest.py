"""Real-PostgreSQL fixtures. TEST_DATABASE_URL if set, else a throwaway embedded server (pgserver).

Tables are created by running Alembic `upgrade head`, so migrations are exercised. The app under
test signs in as rune_api and the publishing server as rune_publish (`app/db_roles.py`), as in
production: a right that is missing fails here. Only fixtures use the owner, `database_url`.
"""

import asyncio
import os
import re
import tempfile
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import NullPool, text
from sqlalchemy.ext.asyncio import create_async_engine

from app import db_roles
from app.core.config import Settings
from app.main import create_app
from tests.conftest import TEST_SECRET

BACKEND_DIR = Path(__file__).resolve().parents[2]


def _asyncpg_url(url: str) -> str:
    return re.sub(r"^postgres(ql)?(\+\w+)?://", "postgresql+asyncpg://", url)


def alembic_config(url: str) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    return cfg


def _migrate(url: str) -> None:
    command.upgrade(alembic_config(url), "head")


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    env_url = os.environ.get("TEST_DATABASE_URL")
    server = None
    if env_url:
        url = _asyncpg_url(env_url)
    else:
        try:
            import pgserver

            server = pgserver.get_server(tempfile.mkdtemp(prefix="rune-pg-"), cleanup_mode="delete")
            url = _asyncpg_url(server.get_uri())
        except Exception as exc:  # pragma: no cover - environment dependent
            pytest.skip(f"No PostgreSQL: TEST_DATABASE_URL unset and pgserver failed ({exc!r})")
    try:
        _migrate(url)
        yield url
    finally:
        if server is not None:
            server.cleanup()


@pytest.fixture(scope="session")
def role_urls(database_url, tmp_path_factory) -> dict[str, str]:
    folder = tmp_path_factory.mktemp("access")
    asyncio.run(db_roles.apply(database_url, folder))
    return {n: (folder / n / "database_url").read_text("utf-8") for n in ("api", "publish")}


@pytest.fixture
def db_settings(role_urls, tmp_path) -> Settings:
    return Settings(
        var_dir=tmp_path / "var",
        app_env="test",
        jwt_secret=TEST_SECRET,
        cookie_secure=False,
        database_url=role_urls["api"],
        rate_limit_auth_per_minute=1000,
        rate_limit_default_per_minute=100000,
        rate_limit_projects_per_minute=100000,
        max_document_bytes=200_000,
        _env_file=None,
    )


@pytest.fixture
async def app(db_settings, database_url):
    app = create_app(db_settings)
    owner = create_async_engine(database_url, poolclass=NullPool)
    async with owner.begin() as conn:
        await conn.execute(
            text("TRUNCATE users, jobs_queue, billing_events, rate_windows, sign_in_waits CASCADE")
        )
    yield app
    await app.state.engine.dispose()


def make_client(app) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test", follow_redirects=True
    )


@pytest.fixture
async def client(app):
    async with make_client(app) as c:
        yield c


CSRF = {"X-Rune-CSRF": "1"}
PASSWORD = "correct-horse-battery"


async def register(client: httpx.AsyncClient, email: str = "a@example.com") -> httpx.Response:
    return await client.post(
        "/auth/register", json={"email": email, "password": PASSWORD, "display_name": "A"}
    )


@pytest.fixture
async def user_a(client):
    r = await register(client, "a@example.com")
    assert r.status_code == 201, r.text
    return client


@pytest.fixture
async def client_b(app):
    async with make_client(app) as c:
        r = await register(c, "b@example.com")
        assert r.status_code == 201
        yield c


@pytest.fixture
async def people(app):
    from tests.integration.biz import People

    factory = People(app)
    yield factory
    await factory.close()

"""App-level behaviour that needs no database."""

import httpx
import pytest

from app.core import security
from app.main import create_app
from tests.conftest import TEST_SECRET


@pytest.fixture
async def client(settings):
    app = create_app(settings)

    @app.get("/boom")
    async def boom():
        raise RuntimeError("secret internals")

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_health_no_db(client):
    r = await client.get("/health")
    assert r.status_code == 200 and r.json() == {"status": "ok"}
    assert r.headers["x-request-id"]


async def test_request_id_echoed_and_sanitised(client):
    r = await client.get("/health", headers={"X-Request-ID": "abc-123"})
    assert r.headers["x-request-id"] == "abc-123"
    r = await client.get("/health", headers={"X-Request-ID": "bad id\twith spaces"})
    assert r.headers["x-request-id"] != "bad id\twith spaces"


async def test_404_envelope(client):
    r = await client.get("/nope")
    assert r.status_code == 404
    err = r.json()["error"]
    assert err["code"] == "not_found" and "message" in err and "details" in err


async def test_validation_envelope(client):
    r = await client.post("/auth/login", json={"email": "not-an-email"})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error" and isinstance(err["details"], list)


async def test_unexpected_exception_is_500_without_leak(client):
    r = await client.get("/boom")
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "internal_error"
    assert "secret internals" not in r.text and "Traceback" not in r.text


async def test_unauthenticated_projects(client):
    r = await client.get("/projects")
    assert r.status_code == 401 and r.json()["error"]["code"] == "not_authenticated"


async def test_bad_bearer_token(client):
    r = await client.get("/auth/me", headers={"Authorization": "Bearer garbage"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "invalid_token"


async def test_cookie_auth_post_requires_csrf_header(client):
    import uuid

    tok = security.create_access_token(uuid.uuid4(), TEST_SECRET, 900)
    r = await client.post("/projects", json={"name": "x"}, headers={"Cookie": f"rune_access={tok}"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf_failed"


async def test_cors_preflight_allows_csrf_header_only_for_known_origin(client):
    ok = await client.options(
        "/projects",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "x-rune-csrf,content-type",
        },
    )
    assert (
        ok.status_code == 200
        and ok.headers["access-control-allow-origin"] == "http://localhost:5173"
    )
    bad = await client.options(
        "/projects",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "x-rune-csrf",
        },
    )
    assert "access-control-allow-origin" not in bad.headers


async def test_rate_limit_429_with_retry_after(settings):
    s = settings.model_copy(update={"rate_limit_auth_per_minute": 2})
    app = create_app(s)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        # invalid bodies: 422 each time, but they still count toward the limit
        codes = [(await c.post("/auth/login", json={})).status_code for _ in range(3)]
    assert codes == [422, 422, 429]
    last = None
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        last = await c.post("/auth/login", json={})
    assert last.status_code == 429 and int(last.headers["retry-after"]) >= 1
    assert last.json()["error"]["code"] == "rate_limited"

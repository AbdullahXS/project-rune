import pytest
from sqlalchemy import text

from tests.integration.conftest import CSRF, PASSWORD, make_client, register

pytestmark = pytest.mark.integration


async def test_register_sets_cookies_and_me(client):
    r = await register(client, "Mixed@Example.com")
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["email"] == "mixed@example.com" and body["access_token"] is None
    set_cookie = " ".join(r.headers.get_list("set-cookie")).lower()
    assert "httponly" in set_cookie and "samesite=lax" in set_cookie and "path=/auth" in set_cookie
    me = await client.get("/auth/me")
    assert me.status_code == 200 and me.json()["email"] == "mixed@example.com"


async def test_register_duplicate_case_insensitive(client):
    assert (await register(client, "dup@example.com")).status_code == 201
    r = await register(client, "DUP@example.com")
    assert r.status_code == 409 and r.json()["error"]["code"] == "email_taken"


async def test_weak_password_rejected(client):
    r = await client.post("/auth/register", json={"email": "w@example.com", "password": "short"})
    assert r.status_code == 422


async def test_login_generic_error(client):
    await register(client, "x@example.com")
    async with make_client(client._transport.app) as other:
        wrong_pw = await other.post(
            "/auth/login", json={"email": "x@example.com", "password": "nope-nope-nope"}
        )
        no_user = await other.post(
            "/auth/login", json={"email": "ghost@example.com", "password": "nope-nope-nope"}
        )
    assert wrong_pw.status_code == no_user.status_code == 401
    assert wrong_pw.json() == no_user.json()


async def test_login_desktop_returns_tokens_in_body_and_bearer_works(app, client):
    await register(client, "d@example.com")
    async with make_client(app) as dc:
        r = await dc.post(
            "/auth/login",
            json={"email": "D@example.com", "password": PASSWORD, "client": "desktop"},
        )
        assert r.status_code == 200 and not r.headers.get_list("set-cookie")
        body = r.json()
        assert body["access_token"] and body["refresh_token"]
        me = await dc.get("/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
        assert me.status_code == 200
        # bearer-authenticated mutations need no CSRF header
        p = await dc.post(
            "/projects",
            json={"name": "P"},
            headers={"Authorization": f"Bearer {body['access_token']}"},
        )
        assert p.status_code == 201
        rf = await dc.post(
            "/auth/refresh", json={"client": "desktop", "refresh_token": body["refresh_token"]}
        )
        assert rf.status_code == 200 and rf.json()["refresh_token"] != body["refresh_token"]


async def test_refresh_rotation_and_reuse_detection(app, client):
    await register(client, "r@example.com")
    async with make_client(app) as dc:
        login = (
            await dc.post(
                "/auth/login",
                json={"email": "r@example.com", "password": PASSWORD, "client": "desktop"},
            )
        ).json()
        t1 = login["refresh_token"]
        r2 = await dc.post("/auth/refresh", json={"client": "desktop", "refresh_token": t1})
        t2 = r2.json()["refresh_token"]
        assert r2.status_code == 200 and t2 != t1
        # some time later (at once it is two tabs side by side, test_staying_signed_in.py)
        async with app.state.engine.begin() as conn:
            await conn.execute(
                text("UPDATE refresh_tokens SET revoked_at = revoked_at - interval '1 minute'")
            )
        # replay of the already-rotated token -> rejected AND the whole family is revoked
        replay = await dc.post("/auth/refresh", json={"client": "desktop", "refresh_token": t1})
        assert replay.status_code == 401
        victim = await dc.post("/auth/refresh", json={"client": "desktop", "refresh_token": t2})
        assert victim.status_code == 401
    async with app.state.engine.connect() as conn:
        n = await conn.scalar(text("SELECT count(*) FROM refresh_tokens WHERE revoked_at IS NULL"))
    # only the register-session token (a different family) remains active
    assert n == 1


async def test_cookie_refresh_requires_csrf_header_and_rotates(client):
    await register(client, "c@example.com")
    assert (await client.post("/auth/refresh")).status_code == 403
    old = client.cookies.get("rune_refresh")
    r = await client.post("/auth/refresh", headers=CSRF)
    assert r.status_code == 200
    assert client.cookies.get("rune_refresh") != old
    assert (await client.get("/auth/me")).status_code == 200


async def test_logout_revokes(client):
    await register(client, "l@example.com")
    refresh_cookie = client.cookies.get("rune_refresh")
    assert (await client.post("/auth/logout")).status_code == 403  # CSRF
    out = await client.post("/auth/logout", headers=CSRF)
    assert out.status_code == 204
    assert (await client.get("/auth/me")).status_code == 401
    client.cookies.set("rune_refresh", refresh_cookie, path="/auth")
    assert (await client.post("/auth/refresh", headers=CSRF)).status_code == 401


async def test_stored_refresh_token_is_hashed(app, client):
    await register(client, "h@example.com")
    raw = client.cookies.get("rune_refresh")
    async with app.state.engine.connect() as conn:
        rows = (await conn.execute(text("SELECT token_hash FROM refresh_tokens"))).scalars().all()
    assert rows and raw not in rows and all(len(h) == 64 for h in rows)


async def test_health_ready(client):
    r = await client.get("/health/ready")
    assert r.status_code == 200 and r.json()["db"] == "up"

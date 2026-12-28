"""Regressions for the backend security review. Each test asserts the safe behaviour."""

import asyncio
import base64
import contextlib
import gzip
import io
import time
import tracemalloc
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from sqlalchemy import text

from app.core import outbound
from app.core.logging import configure_logging
from app.main import create_app
from app.services import queue
from tests.integration.biz import join, make_org, make_project, make_workspace, ok
from tests.integration.conftest import make_client
from tests.integration.prod import studio
from tests.integration.test_commercial import WEBHOOK_KEY, _event, _send
from tests.integration.test_platform import (  # noqa: F401 - fixtures
    _provider,
    catalogue,
    key,
    receiver,
)

# ruff: noqa: F811
pytestmark = pytest.mark.integration


async def setup_sso(owner, org, issuer, **extra):
    return ok(
        await owner.put(
            f"/orgs/{org}/integrations/oidc",
            json={
                "issuer": issuer,
                "client_id": "rune",
                "client_secret": "s3cret",
                "domains": ["acme.example"],
                "default_role": "viewer",
                **extra,
            },
        )
    )


CSRF = {"X-Rune-CSRF": "1"}


async def sso(browser, org, claims, **who):
    started = ok(await browser.post(f"/auth/oidc/{org}/start", headers=CSRF))
    q = parse_qs(urlsplit(started["url"]).query)
    claims.clear()
    claims.update(who, nonce=q["nonce"][0])
    done = await browser.get(
        "/auth/oidc/callback", params={"state": q["state"][0], "code": "c"}, follow_redirects=False
    )
    return done.headers["location"]


async def test_sso_session_does_not_reach_another_organisation(people, receiver, monkeypatch):
    boss = await people.make("boss")
    x = await make_org(boss, "x")
    claims = {}
    issuer = _provider(receiver, monkeypatch, claims)
    await setup_sso(boss, x, issuer)
    person, impostor = people.client(), people.client()
    who = {"sub": "1", "email": "ann@acme.example", "name": "Ann"}
    assert "sso=ok" in await sso(person, x, claims, **who)
    assert "sso=ok" in await sso(impostor, x, claims, **who)  # x's provider vouches for "Ann" again
    y_owner = await people.make("yowner")
    y = await make_org(y_owner, "y")
    ws = await make_workspace(y_owner, y, "secret ws")
    p = await make_project(y_owner, y, ws, "Y secret")
    token = ok(
        await y_owner.post(
            f"/orgs/{y}/invitations", json={"email": who["email"], "role": "creator"}
        ),
        201,
    )["token"]
    ok(await person.post("/invitations/accept", json={"token": token}, headers=CSRF))
    r = await impostor.get(f"/projects/{p['id']}")
    assert r.status_code == 401
    assert (await impostor.post("/auth/refresh", headers=CSRF)).status_code == 401
    # The real person's session from before is limited the same way; their password is not.
    assert (await person.get("/orgs")).status_code == 401


async def test_sso_cannot_replace_a_signed_in_session(people, receiver, monkeypatch):
    evil = await people.make("evil")
    x = await make_org(evil, "x")
    claims = {}
    issuer = _provider(receiver, monkeypatch, claims)
    await setup_sso(evil, x, issuer)
    victim = await people.make("victim")
    # Another site can only navigate: that starts nothing.
    r = await victim.get(f"/auth/oidc/{x}/start", follow_redirects=False)
    assert r.status_code == 405 and "set-cookie" not in r.headers
    assert (await people.client().post(f"/auth/oidc/{x}/start")).status_code == 403
    where = await sso(victim.client, x, claims, sub="9", email="trap@acme.example")
    assert "sso_error=sso_signed_in" in where
    me = ok(await victim.get("/auth/me"))["email"]
    assert me == victim.email


async def test_sso_provisioning_checks_the_inviter(people, receiver, monkeypatch):
    s = await studio(people)
    claims = {}
    issuer = _provider(receiver, monkeypatch, claims)
    await setup_sso(s.owner, s.org, issuer, default_role=None)
    adm = await join(s.owner, s.org, await people.make("adm"), "admin")
    invite = {"email": "friend@acme.example", "role": "admin"}
    ok(await adm.post(f"{s.base}/invitations", json=invite), 201)
    assert (await s.owner.delete(f"{s.base}/members/{adm.id}")).status_code == 204
    friend = people.client()
    where = await sso(friend, s.org, claims, sub="7", email="friend@acme.example")
    assert "sso=ok" not in where
    assert (await friend.get(f"{s.base}/api-keys")).status_code == 401


async def test_client_secret_is_not_sent_to_a_new_issuer(people, receiver, monkeypatch):
    s = await studio(people)
    claims = {}
    _provider(receiver, monkeypatch, claims)
    inner = outbound.transport
    seen = []

    def spy(request):
        if request.url.path == "/token":
            seen.append((request.headers["host"], request.headers.get("authorization")))
        reply = inner.handler(request)
        if request.url.path.startswith("/.well-known"):
            return httpx.Response(
                200,
                content=reply.content.replace(b"id.example.com", request.headers["host"].encode()),
            )
        return reply

    monkeypatch.setattr(outbound, "transport", httpx.MockTransport(spy))
    receiver.answers["other.example.net"] = ["93.184.216.40"]
    await setup_sso(s.owner, s.org, "https://id.example.com", client_secret="stored-secret")
    second = await join(s.owner, s.org, await people.make("second"), "owner")
    r = await second.put(
        f"{s.base}/integrations/oidc",
        json={
            "issuer": "https://other.example.net",
            "client_id": "rune",
            "domains": ["acme.example"],
        },
    )
    if r.status_code == 200:
        await sso(people.client(), s.org, claims, sub="1", email="a@acme.example")
    got = [(h, base64.b64decode(a.split()[1]).decode()) for h, a in seen]
    assert not any("stored-secret" in v for _, v in got)


async def test_extension_idempotency_is_per_person(people, catalogue):
    s = await studio(people)
    catalogue(("1.0.0", ["jobs:write"]))
    ok(
        await s.owner.post(
            f"{s.base}/extensions",
            json={"extension_id": "test.ext", "accepted_permissions": ["jobs:write"]},
        ),
        201,
    )
    ws = await make_workspace(s.owner, s.org, "board only", restricted=True)
    outsider = await join(s.owner, s.org, await people.make("outsider"), "viewer")
    job = ok(
        await s.owner.post(
            f"{s.base}/jobs",
            json={"workspace_id": ws, "title": "Acquisition", "description": "buy Initech"},
        ),
        201,
    )
    assert (await outsider.get(f"{s.base}/jobs/{job['id']}")).status_code == 404

    async def auth(a):
        return {
            "Authorization": "Bearer "
            + ok(await a.post(f"{s.base}/extensions/test.ext/token"))["token"],
            "Idempotency-Key": f"start-{job['id']}",
        }

    api = people.client()
    url = f"/v1/jobs/{job['id']}/transition"
    body = {"to": "in_production"}
    plain = await auth(outsider)
    plain.pop("Idempotency-Key")
    ok(await api.post(url, json=body, headers=await auth(s.owner)))
    assert (await api.post(url, json=body, headers=plain)).status_code == 404
    r = await api.post(url, json=body, headers=await auth(outsider))
    assert r.status_code == 404


async def test_extension_without_permissions_sees_no_names(people, catalogue):
    s = await studio(people)
    catalogue(("1.0.0", []))
    ok(
        await s.owner.post(
            f"{s.base}/extensions", json={"extension_id": "test.ext", "accepted_permissions": []}
        ),
        201,
    )
    t = ok(await s.owner.post(f"{s.base}/extensions/test.ext/token"))["token"]
    r = await people.client().get("/v1/workspaces", headers={"Authorization": f"Bearer {t}"})
    assert r.status_code == 403


async def test_unpaid_first_invoice_gives_no_plan(people, app):
    st = app.state.settings
    st.default_plan, st.stripe_secret_key, st.stripe_webhook_secret, st.stripe_price_business = (
        "free",
        "local-fake",
        WEBHOOK_KEY,
        "price_b",
    )
    owner = await people.make("owner")
    org = await make_org(owner, "o")
    hook = people.client()
    now = int(time.time())
    sub = {
        "id": "sub_1",
        "customer": "cus_1",
        "status": "incomplete",
        "metadata": {"org_id": org},
        "items": {"data": [{"price": {"id": "price_b"}}]},
    }

    async def plan():
        v = ok(await owner.get(f"/orgs/{org}/plan"))
        return v["plan"], v["billing"]["status"]

    assert (
        await _send(hook, _event(1, now, "customer.subscription.created", sub))
    ).status_code == 204
    # The status proves that the event was processed, not skipped as a repeat.
    assert await plan() == ("free", "incomplete")
    assert (
        await _send(hook, _event(2, now + 1, "invoice.payment_failed", {"customer": "cus_1"}))
    ).status_code == 204
    b = await plan()
    ended = {**sub, "status": "canceled", "ended_at": now - 5}
    await _send(hook, _event(3, now + 2, "customer.subscription.deleted", ended))
    await _send(hook, _event(4, now + 3, "invoice.payment_failed", {"customer": "cus_1"}))
    d = await plan()
    assert b == ("free", "incomplete") and d == ("free", "canceled")


async def test_database_errors_do_not_log_values(app, people):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        configure_logging("prod")  # the logger keeps the stream it is configured with
        r = await people.client().post(
            "/auth/register",
            json={
                "email": "nul@example.com",
                "password": "correct-horse-battery",
                "display_name": "a\x00b",
            },
        )
    configure_logging("test")
    log = out.getvalue()
    assert "correct-horse" not in log and "nul@example.com" not in log
    i = log.find("$argon2")
    assert r.status_code == 422 and i < 0


class Local(httpx.AsyncBaseTransport):
    """Sends to a local plain-HTTP server; httpx's real timeouts still apply."""

    def __init__(self, port):
        self.port, self.inner = port, httpx.AsyncHTTPTransport()

    async def handle_async_request(self, r):
        r.url = r.url.copy_with(scheme="http", host="127.0.0.1", port=self.port)
        return await self.inner.handle_async_request(r)


@pytest.fixture
async def drip(monkeypatch):
    """Answers with 60 KB, one byte every half second: under any per-read timeout."""
    hits = []

    async def serve(reader, writer):
        try:
            await reader.readuntil(b"\r\n\r\n")
            hits.append(1)
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: 60000\r\n\r\n")
            while True:
                writer.write(b" ")
                await writer.drain()
                await asyncio.sleep(0.5)
        except (ConnectionError, asyncio.IncompleteReadError):
            pass
        finally:
            writer.close()

    server = await asyncio.start_server(serve, "127.0.0.1", 0)

    async def resolve(host, port):
        return ["93.184.216.34"]

    monkeypatch.setattr(outbound, "resolve", resolve)
    monkeypatch.setattr(outbound, "transport", Local(server.sockets[0].getsockname()[1]))
    monkeypatch.setattr(outbound, "TIMEOUT_SECONDS", 3)
    yield hits
    server.close()


async def _oidc(owner, org):
    ok(
        await owner.put(
            f"/orgs/{org}/integrations/oidc",
            json={
                "issuer": "https://slow.example.com",
                "client_id": "x",
                "client_secret": "x",
                "domains": ["x.example"],
            },
        )
    )


async def test_anonymous_sso_start_cannot_exhaust_the_pool(people, drip, monkeypatch):
    evil = await people.make("evil")
    org = await make_org(evil, "evil")
    await _oidc(evil, org)
    victim = await people.make("victim")
    ok(await victim.get("/orgs"))
    monkeypatch.setattr(outbound, "TIMEOUT_SECONDS", 8)
    anon = people.client()
    held = [
        asyncio.create_task(anon.post(f"/auth/oidc/{org}/start", headers=CSRF)) for _ in range(20)
    ]
    async with asyncio.timeout(7):  # all waiting on the provider at once
        while len(drip) < 20:  # noqa: ASYNC110 - counting what a socket server saw
            await asyncio.sleep(0.05)
    try:  # and none of them holding a connection
        r = await asyncio.wait_for(victim.get("/orgs"), 5)
        outcome = r.status_code
    except TimeoutError:
        outcome = "no answer in 8 s"
    _, waiting = await asyncio.wait(held, timeout=12)  # the whole exchange is bounded
    assert not waiting
    assert outcome == 200


async def test_slow_webhook_cannot_stop_the_worker(people, app, drip):
    evil = await people.make("evil")
    org = await make_org(evil, "evil")
    hook = ok(
        await evil.post(
            f"/orgs/{org}/webhooks",
            json={"url": "https://slow.example.com/", "events": ["job.created"]},
        ),
        201,
    )
    async with app.state.engine.begin() as c:
        await c.execute(text("DELETE FROM jobs_queue"))
    ok(await evil.post(f"/orgs/{org}/webhooks/{hook['id']}/test"), 202)
    forgot = {"email": "evil@example.com"}
    await people.client().post("/auth/password/forgot", json=forgot)
    await asyncio.wait_for(queue.drain(app.state.settings, app.state.session_factory), 15)
    async with app.state.engine.begin() as c:
        rows = (
            await c.execute(text("SELECT kind, attempts, done_at IS NOT NULL FROM jobs_queue"))
        ).all()
    assert len(rows) >= 2 and all(attempts for _, attempts, _ in rows)


async def test_sso_start_limit_counts_one_organisation_once(people, app, receiver):
    evil = await people.make("evil")
    org = await make_org(evil, "evil")
    s = app.state.settings
    s.rate_limit_auth_per_minute = 2
    anon = people.client()
    seen = []
    for form in (
        org,
        org,
        org,
        org.upper(),
        org.replace("-", ""),
        "{" + org + "}",
        "urn:uuid:" + org,
    ):
        seen.append((await anon.post(f"/auth/oidc/{form}/start", headers=CSRF)).status_code)
    assert seen[2:] == [429] * 5


async def test_compressed_reply_is_capped(monkeypatch):
    bomb = gzip.compress(b"\0" * 60_000_000)

    async def serve(reader, writer):
        await reader.readuntil(b"\r\n\r\n")
        writer.write(
            b"HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: %d\r\n\r\n" % len(bomb)
            + bomb
        )
        await writer.drain()
        writer.close()

    server = await asyncio.start_server(serve, "127.0.0.1", 0)

    async def resolve(host, port):
        return ["93.184.216.34"]

    monkeypatch.setattr(outbound, "resolve", resolve)
    monkeypatch.setattr(outbound, "transport", Local(server.sockets[0].getsockname()[1]))
    tracemalloc.start()
    with pytest.raises(outbound.BlockedAddress):
        await outbound.request("GET", "https://a.example.com/")
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    server.close()
    assert peak < 5_000_000


async def test_anonymous_v1_burst_does_not_deadlock_the_pool(db_settings, app, people):
    victim = await people.make("victim")
    prod = create_app(db_settings.model_copy(update={"rate_limit_backend": "postgres"}))
    try:
        async with make_client(prod) as c:
            c.cookies = victim.client.cookies
            ok(await c.get("/orgs"))
            async with make_client(prod) as anon:
                burst = [
                    asyncio.create_task(
                        anon.get("/v1/me", headers={"Authorization": "Bearer rk_nope"})
                    )
                    for _ in range(40)
                ]
                await asyncio.sleep(1)
                t = time.perf_counter()
                r = await c.get("/orgs")
                took = time.perf_counter() - t
                await asyncio.gather(*burst, return_exceptions=True)
        assert r.status_code == 200 and took < 5
    finally:
        await prod.state.engine.dispose()


async def test_undeclared_length_is_capped_too(people, app):
    big = b'{"email":"a@example.com","password":"' + b"x" * 8_000_000 + b'"}'
    anon = people.client()
    h = {"Content-Type": "application/json"}
    await anon.post("/auth/login", content=big, headers=h)
    read = 0

    async def chunks():
        nonlocal read
        for i in range(0, len(big), 65536):
            read += len(big[i : i + 65536])
            yield big[i : i + 65536]

    chunked = await anon.post("/auth/login", content=chunks(), headers=h)
    assert chunked.status_code == 413


async def test_replays_and_moved_secrets_and_invited_grants(people, receiver, monkeypatch):
    s = await studio(people)
    # The same person loses sight of the object: the stored answer is not repeated.
    admin = await join(s.owner, s.org, await people.make("adm"), "admin")
    made = ok(
        await admin.post(f"{s.base}/api-keys", json={"name": "k", "scopes": ["jobs:write"]}), 201
    )
    auth = {"Authorization": f"Bearer {made['token']}", "Idempotency-Key": "once"}
    api = people.client()
    body = {"workspace_id": s.ws, "title": "x"}
    ok(await api.post("/v1/jobs", json=body, headers=auth), 201)
    ok(await s.owner.patch(f"{s.base}/members/{admin.id}", json={"status": "suspended"}))
    assert (await api.post("/v1/jobs", json=body, headers=auth)).status_code == 401

    s3 = {"endpoint": "https://s3.example.com", "bucket": "bkt", "access_key_id": "AK"}
    url = f"{s.base}/integrations/s3_export"
    ok(await s.owner.put(url, json={**s3, "secret_access_key": "not-real"}))
    ok(await s.owner.put(url, json={**s3, "bucket": "other"}))
    r = await s.owner.put(url, json={**s3, "endpoint": "https://elsewhere.example.com"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "secret_required"

    # Single sign-on grants exactly what accepting the invitation would.
    claims: dict = {}
    issuer = _provider(receiver, monkeypatch, claims)
    await setup_sso(s.owner, s.org, issuer, default_role=None)
    invite = {
        "email": "new@acme.example",
        "role": "creator",
        "workspace_ids": [s.ws],
        "workspace_level": "edit",
    }
    ok(await s.owner.post(f"{s.base}/invitations", json=invite), 201)
    browser = people.client()
    assert "sso=ok" in await sso(browser, s.org, claims, sub="n", email="new@acme.example")
    ok(await browser.get(f"/projects/{s.project['id']}"))
    listed = ok(await s.owner.get(f"{s.base}/invitations"))
    assert next(i for i in listed if i["email"] == "new@acme.example")["status"] == "accepted"

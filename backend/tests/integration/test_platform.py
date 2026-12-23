"""API keys, /v1, webhooks (including SSRF defences) and extensions."""

import hashlib
import hmac
import json

import httpx
import pytest

from app.core import outbound
from app.services import extension_catalogue
from tests.integration.biz import file_part, join, ok, png, run_jobs
from tests.integration.prod import make_job, studio

pytestmark = pytest.mark.integration


async def key(s, scopes, **extra) -> tuple[dict, dict]:
    body = {"name": "ci", "scopes": scopes, **extra}
    made = ok(await s.owner.post(f"{s.base}/api-keys", json=body), 201)
    return made, {"Authorization": f"Bearer {made['token']}"}


ALL = [
    "projects:read",
    "projects:write",
    "resources:read",
    "resources:write",
    "clients:read",
    "requests:read",
    "requests:write",
    "jobs:read",
    "jobs:write",
    "reviews:read",
    "deliveries:read",
]


async def test_keys_are_shown_once_scoped_and_admin_only(people):
    s = await studio(people)
    for actor in (s.maker, s.guest):
        r = await actor.post(f"{s.base}/api-keys", json={"name": "x", "scopes": ALL})
        assert r.status_code == 403
    r = await s.owner.post(f"{s.base}/api-keys", json={"name": "x", "scopes": ["all:everything"]})
    assert r.status_code == 422
    made, auth = await key(s, ["jobs:read"])
    listed = ok(await s.owner.get(f"{s.base}/api-keys"))[0]
    assert listed["prefix"] == made["token"][:10] and "token" not in listed
    api = people.client()
    assert ok(await api.get("/v1/me", headers=auth))["scopes"] == ["jobs:read"]
    assert ok(await api.get("/v1/jobs", headers=auth))["items"] == []
    r = await api.get("/v1/projects", headers=auth)
    assert r.status_code == 403 and r.json()["error"]["code"] == "missing_scope"
    assert (await api.post("/v1/jobs", headers=auth, json={})).status_code in (403, 422)
    # A key is not a session, and a session is not a key.
    assert (await api.get(f"{s.base}/jobs", headers=auth)).status_code == 401
    assert (await s.owner.get("/v1/me")).status_code == 401
    assert ok(await s.owner.get(f"{s.base}/api-keys"))[0]["last_used_at"]
    assert (await s.owner.delete(f"{s.base}/api-keys/{made['id']}")).status_code == 204
    assert (await api.get("/v1/me", headers=auth)).status_code == 401


async def test_key_stops_when_its_creator_loses_the_role(people):
    s = await studio(people)
    admin = await join(s.owner, s.org, await people.make("admin"), "admin")
    made = ok(
        await admin.post(f"{s.base}/api-keys", json={"name": "a", "scopes": ["jobs:read"]}), 201
    )
    auth = {"Authorization": f"Bearer {made['token']}"}
    api = people.client()
    ok(await api.get("/v1/me", headers=auth))
    ok(await s.owner.patch(f"{s.base}/members/{admin.id}", json={"role": "creator"}))
    assert (await api.get("/v1/me", headers=auth)).status_code == 401
    ok(await s.owner.patch(f"{s.base}/members/{admin.id}", json={"role": "admin"}))
    ok(await api.get("/v1/me", headers=auth))
    assert (await s.owner.delete(f"{s.base}/members/{admin.id}")).status_code == 204
    assert (await api.get("/v1/me", headers=auth)).status_code == 401


async def test_v1_reads_and_writes_with_idempotency(people):
    s = await studio(people)
    _, auth = await key(s, ALL)
    api = people.client()
    projects = ok(await api.get("/v1/projects", headers=auth))["items"]
    assert [p["id"] for p in projects] == [s.project["id"]]
    document = ok(await api.get(f"/v1/projects/{s.project['id']}/document", headers=auth))
    ok(
        await api.put(
            f"/v1/projects/{s.project['id']}/document",
            headers=auth,
            json={"base_revision": document["revision"], "document": document["document"]},
        )
    )
    body = {"workspace_id": s.ws, "title": "From the API"}
    once = {**auth, "Idempotency-Key": "job-1"}
    first = await api.post("/v1/jobs", headers=once, json=body)
    again = await api.post("/v1/jobs", headers=once, json=body)
    assert ok(first, 201) == ok(again, 201)
    assert len(ok(await api.get("/v1/jobs", headers=auth))["items"]) == 1
    r = await api.post("/v1/jobs", headers=once, json={**body, "title": "other"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "idempotency_key_reuse"
    # A failed request leaves the key free.
    bad = {**auth, "Idempotency-Key": "job-2"}
    missing = {"workspace_id": s.org, "title": "x"}
    assert (await api.post("/v1/jobs", headers=bad, json=missing)).status_code == 404
    ok(await api.post("/v1/jobs", headers=bad, json=body), 201)

    upload = {**auth, "Idempotency-Key": "file-1"}
    fields = {"workspace_id": s.ws, "name": "Logo"}
    a = await api.post("/v1/resources", headers=upload, files=file_part(png()), data=fields)
    b = await api.post("/v1/resources", headers=upload, files=file_part(png()), data=fields)
    assert ok(a, 201)["id"] == ok(b, 201)["id"]
    content = await api.get(f"/v1/resources/{ok(a, 201)['id']}/content", headers=auth)
    assert content.status_code == 200
    assert ok(await api.get("/v1/clients", headers=auth))["items"] == [
        {"id": s.client, "name": "acme co"}
    ]
    assert first.headers["x-ratelimit-limit"] == "300"
    for url in ("/v1/requests", "/v1/reviews", "/v1/deliveries", "/v1/workspaces"):
        ok(await api.get(url, headers=auth))


async def test_v1_isolation_and_workspace_restriction(people):
    a = await studio(people, "acme")
    e = await studio(people, "evil", (9, 8, 7))
    other = ok(await a.owner.post(f"{a.base}/workspaces", json={"name": "other"}), 201)["id"]
    elsewhere = ok(
        await a.owner.post(f"{a.base}/projects", json={"name": "o", "workspace_id": other}), 201
    )
    job = await make_job(a)
    _, evil = await key(e, ALL)
    _, limited = await key(a, ALL, workspace_ids=[other])
    api = people.client()
    for url in (
        f"/v1/projects/{a.project['id']}",
        f"/v1/projects/{a.project['id']}/document",
        f"/v1/resources/{a.asset['id']}",
        f"/v1/clients/{a.client}",
        f"/v1/jobs/{job['id']}",
    ):
        assert (await api.get(url, headers=evil)).status_code == 404, url
        assert (await api.get(url, headers=limited)).status_code == 404, url
    r = await api.post("/v1/jobs", headers=limited, json={"workspace_id": a.ws, "title": "x"})
    assert r.status_code == 404
    assert [p["id"] for p in ok(await api.get("/v1/projects", headers=limited))["items"]] == [
        elsewhere["id"]
    ]
    assert ok(await api.get("/v1/jobs", headers=limited))["items"] == []
    assert ok(await api.get("/v1/resources", headers=limited))["items"] == []
    assert ok(await api.get("/v1/clients", headers=limited))["items"] == []
    # The person behind a key belongs to two organisations; the key to one.
    await join(a.owner, a.org, e.owner, "admin")
    assert (await api.get(f"/v1/projects/{a.project['id']}", headers=evil)).status_code == 404


class Receiver:
    def __init__(self) -> None:
        self.calls: list[httpx.Request] = []
        self.status = 200

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        return httpx.Response(self.status, content=b"ok")


@pytest.fixture
def receiver(monkeypatch):
    fake = Receiver()
    answers = {"hooks.example.com": ["93.184.216.34"]}

    async def resolve(host, port):
        return answers[host]

    monkeypatch.setattr(outbound, "resolve", resolve)
    monkeypatch.setattr(outbound, "transport", httpx.MockTransport(fake))
    fake.answers = answers
    return fake


async def _retry_now(app):
    from sqlalchemy import text

    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE jobs_queue SET run_at = now() WHERE done_at IS NULL"))
    await run_jobs(app)


async def test_webhooks_are_signed_pinned_retried_and_disabled(people, app, receiver):
    s = await studio(people)
    hooks = f"{s.base}/webhooks"
    body = {"url": "https://hooks.example.com/in?x=1", "events": ["job.created"]}
    assert (await s.maker.post(hooks, json=body)).status_code == 403
    made = ok(await s.owner.post(hooks, json=body), 201)
    assert "secret" not in ok(await s.owner.get(hooks))[0]
    job = await make_job(s, title="Secret campaign")
    await run_jobs(app)
    sent = receiver.calls[-1]
    assert sent.url.host == "93.184.216.34"  # connected to the address that was checked
    assert sent.headers["host"] == "hooks.example.com"
    assert sent.extensions["sni_hostname"] == "hooks.example.com"
    payload = json.loads(sent.content)
    assert payload["type"] == "job.created" and payload["data"]["object_id"] == job["id"]
    assert "Secret campaign" not in sent.content.decode()
    stamp, sig = (p.split("=")[1] for p in sent.headers["rune-signature"].split(","))
    signed = f"{stamp}.".encode() + sent.content
    assert sig == hmac.new(made["secret"].encode(), signed, hashlib.sha256).hexdigest()

    rotated = ok(await s.owner.post(f"{hooks}/{made['id']}/rotate-secret"))
    assert rotated["secret"] != made["secret"]
    ok(await s.owner.post(f"{hooks}/{made['id']}/test"), 202)
    await run_jobs(app)
    assert receiver.calls[-1].headers["rune-signature"].count("v1=") == 2

    log = ok(await s.owner.get(f"{hooks}/{made['id']}/deliveries"))["items"]
    assert [d["status"] for d in log] == ["delivered", "delivered"]
    count = len(receiver.calls)
    ok(await s.owner.post(f"{hooks}/{made['id']}/deliveries/{log[-1]['id']}/redeliver"), 202)
    await run_jobs(app)
    assert json.loads(receiver.calls[count].content)["id"] == payload["id"]

    receiver.status = 302  # a redirect is a failure, never followed
    ok(await s.owner.post(f"{hooks}/{made['id']}/test"), 202)
    await run_jobs(app)
    failed = ok(await s.owner.get(f"{hooks}/{made['id']}/deliveries"))["items"][0]
    assert (failed["status"], failed["attempts"], failed["response_status"]) == ("failed", 1, 302)
    for _ in range(3):
        for _ in range(6):
            ok(await s.owner.post(f"{hooks}/{made['id']}/test"), 202)
        await run_jobs(app)
        await _retry_now(app)
    row = ok(await s.owner.get(hooks))[0]
    assert row["active"] is False and "failures in a row" in row["disabled_reason"]
    ok(await s.owner.patch(f"{hooks}/{made['id']}", json={"active": True}))


async def test_dns_rebinding_and_private_addresses_are_refused(people, app, receiver):
    s = await studio(people)
    hooks = f"{s.base}/webhooks"
    for url in (
        "http://hooks.example.com/",
        "https://127.0.0.1/",
        "https://[::1]/",
        "https://[::ffff:10.0.0.1]/",
        "https://169.254.169.254/latest",
        "https://10.1.2.3/",
        "https://user:pw@hooks.example.com/",
        "https://hooks.example.com:22/",
        "https://localhost/",
    ):
        r = await s.owner.post(hooks, json={"url": url, "events": ["job.created"]})
        assert r.status_code == 422, url
    made = ok(
        await s.owner.post(
            hooks, json={"url": "https://hooks.example.com/", "events": ["job.created"]}
        ),
        201,
    )
    # The name now answers with an internal address (alone, or mixed with a public one).
    for answer in (["10.0.0.5"], ["93.184.216.34", "127.0.0.1"], ["64:ff9b::a00:1"]):
        receiver.answers["hooks.example.com"] = answer
        ok(await s.owner.post(f"{hooks}/{made['id']}/test"), 202)
        await run_jobs(app)
        latest = ok(await s.owner.get(f"{hooks}/{made['id']}/deliveries"))["items"][0]
        assert latest["status"] == "failed" and "not public" in latest["error"]
    assert receiver.calls == []


@pytest.fixture
def catalogue(tmp_path, monkeypatch):
    """A throwaway catalogue whose contents a test can change."""
    (tmp_path / "packages").mkdir()

    def publish(*versions, killed=False):
        items = []
        for version, permissions in versions:
            html = f"<!doctype html><title>{version}</title>".encode()
            (tmp_path / "packages" / f"t-{version}.html").write_bytes(html)
            items.append(
                {
                    "manifest": {
                        "identifier": "test.ext",
                        "name": "Test",
                        "description": "d",
                        "publisher": "Test",
                        "version": version,
                        "appVersion": ">=0.1.0 <1.0.0",
                        "entryPoint": "index.html",
                        "permissions": permissions,
                        "modules": ["production-desk"],
                        "configuration": [
                            {"key": "token", "type": "secret", "label": "Token"},
                            {"key": "days", "type": "number", "label": "Days", "default": 7},
                        ],
                    },
                    "package": f"t-{version}.html",
                    "sha256": hashlib.sha256(html).hexdigest(),
                    "killed": killed,
                }
            )
        (tmp_path / "catalogue.json").write_text(json.dumps({"extensions": items}))
        extension_catalogue._entries.cache_clear()

    monkeypatch.setattr(extension_catalogue, "ROOT", tmp_path)
    yield publish
    extension_catalogue._entries.cache_clear()


async def test_extension_consent_tokens_config_and_kill_switch(people, catalogue):
    s = await studio(people)
    catalogue(("1.0.0", ["jobs:read"]))
    base = f"{s.base}/extensions"
    body = {"extension_id": "test.ext", "accepted_permissions": ["jobs:read"]}
    assert (await s.maker.post(base, json=body)).status_code == 403
    r = await s.owner.post(base, json={"extension_id": "test.ext"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "consent_required"
    installed = ok(await s.owner.post(base, json=body), 201)
    assert installed["config"] == {"days": 7}
    saved = ok(await s.owner.put(f"{base}/test.ext/config", json={"token": "hunter2"}))
    assert saved["secrets_set"] == ["token"] and "hunter2" not in json.dumps(saved)
    assert (await s.owner.put(f"{base}/test.ext/config", json={"days": "x"})).status_code == 422
    package = ok(await s.maker.get(f"{base}/test.ext/package"))
    assert package["html"].startswith("<!doctype html>")

    token = ok(await s.maker.post(f"{base}/test.ext/token"))
    auth = {"Authorization": f"Bearer {token['token']}"}
    api = people.client()
    assert ok(await api.get("/v1/me", headers=auth))["kind"] == "extension"
    ok(await api.get("/v1/jobs", headers=auth))
    assert (await api.get("/v1/projects", headers=auth)).status_code == 403
    assert (await api.get(f"{s.base}/jobs", headers=auth)).status_code == 401
    # A guest's token can do no more than the guest.
    assert (await s.guest.post(f"{base}/test.ext/token")).status_code == 403

    catalogue(("1.0.0", ["jobs:read"]), ("1.1.0", ["jobs:read", "projects:read"]))
    assert ok(await s.owner.get(base))[0]["update"] == "1.1.0"
    r = await s.owner.post(f"{base}/test.ext/update", json={})
    assert r.status_code == 409 and r.json()["error"]["code"] == "consent_required"
    assert (await api.get("/v1/projects", headers=auth)).status_code == 403
    accepted = {"accepted_permissions": ["jobs:read", "projects:read"]}
    ok(await s.owner.post(f"{base}/test.ext/update", json=accepted))
    ok(await api.get("/v1/projects", headers=auth))

    ok(await s.owner.post(f"{base}/test.ext/disable"))
    assert (await api.get("/v1/me", headers=auth)).status_code == 401
    ok(await s.owner.post(f"{base}/test.ext/enable"))
    catalogue(("1.1.0", ["jobs:read", "projects:read"]), killed=True)
    assert (await api.get("/v1/me", headers=auth)).status_code == 401
    assert (await s.maker.post(f"{base}/test.ext/token")).status_code == 410
    assert ok(await s.owner.get(base))[0]["available"] is False
    assert (await s.owner.delete(f"{base}/test.ext")).status_code == 204


async def test_chat_and_s3_integrations(people, app, receiver):
    s = await studio(people)
    base = f"{s.base}/integrations"
    listed = ok(await s.owner.get(base))
    assert [i["configured"] for i in listed] == [False] * 5
    assert (await s.maker.get(base)).status_code == 403
    assert (await s.owner.post(f"{base}/slack/test")).status_code == 409
    for url in ("https://hooks.example.com/services/x", "https://hooks.slack.com/other"):
        r = await s.owner.put(f"{base}/chat/slack", json={"url": url, "events": ["job.created"]})
        assert r.status_code == 422, url
    receiver.answers |= {"hooks.slack.com": ["52.1.1.1"], "s3.example.com": ["93.184.216.35"]}
    url = "https://hooks.slack.com/services/T0/B0/topsecret"
    saved = ok(
        await s.owner.put(f"{base}/chat/slack", json={"url": url, "events": ["job.created"]})
    )
    assert "topsecret" not in json.dumps(saved) and saved["configured"]
    await make_job(s, title="<!channel> launch")
    await run_jobs(app)
    text = json.loads(receiver.calls[-1].content)["text"]
    assert "<!channel>" not in text and "&lt;!channel&gt; launch" in text

    body = {
        "endpoint": "https://s3.example.com",
        "bucket": "deliveries",
        "prefix": "rune/",
        "access_key_id": "AKIAEXAMPLE",
        "secret_access_key": "not-a-real-secret",
    }
    assert (await s.owner.put(f"{base}/s3_export", json=body)).status_code == 200
    assert ok(await s.owner.post(f"{base}/s3_export/test")) == {"ok": True, "error": ""}
    sent = receiver.calls[-1]
    assert sent.method == "PUT" and sent.url.path == "/deliveries/rune/rune-test.txt"
    assert sent.headers["authorization"].startswith("AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/")


def _provider(receiver, monkeypatch, claims: dict):
    """A local OpenID provider: discovery, keys and token endpoint."""
    import time

    import jwt
    from cryptography.hazmat.primitives.asymmetric import rsa

    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(private.public_key()))
    issuer = "https://id.example.com"
    receiver.answers["id.example.com"] = ["93.184.216.36"]

    def handle(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/.well-known/openid-configuration":
            return httpx.Response(
                200,
                json={
                    "issuer": issuer,
                    "authorization_endpoint": f"{issuer}/authorize",
                    "token_endpoint": f"{issuer}/token",
                    "jwks_uri": f"{issuer}/keys",
                },
            )
        if path == "/keys":
            return httpx.Response(200, json={"keys": [{**jwk, "kid": "1"}]})
        body = {
            "iss": issuer,
            "aud": "rune",
            "iat": int(time.time()),
            "exp": int(time.time()) + 300,
            "email_verified": True,
            **claims,
        }
        token = jwt.encode(body, private, algorithm="RS256", headers={"kid": "1"})
        return httpx.Response(200, json={"id_token": token})

    monkeypatch.setattr(outbound, "transport", httpx.MockTransport(handle))
    return issuer


async def test_oidc_sign_in_never_takes_over_accounts(people, app, receiver, monkeypatch):
    from urllib.parse import parse_qs, urlsplit

    s = await studio(people)
    claims: dict = {}
    issuer = _provider(receiver, monkeypatch, claims)
    body = {
        "issuer": issuer,
        "client_id": "rune",
        "client_secret": "s3cret",
        "domains": ["acme.example"],
        "default_role": "viewer",
    }
    url = f"{s.base}/integrations/oidc"
    admin = await join(s.owner, s.org, await people.make("admin"), "admin")
    assert (await admin.put(url, json=body)).status_code == 403  # owners only
    ok(await s.owner.put(url, json=body))

    async def sign_in(browser, nonce=None, **who):
        r = await browser.get(f"/auth/oidc/{s.org}/start", follow_redirects=False)
        assert r.status_code == 303, r.text
        query = parse_qs(urlsplit(r.headers["location"]).query)
        assert query["code_challenge_method"] == ["S256"]
        claims.clear()
        claims.update(who, nonce=nonce or query["nonce"][0])
        done = await browser.get(
            "/auth/oidc/callback",
            params={"state": query["state"][0], "code": "abc"},
            follow_redirects=False,
        )
        return done.headers["location"], query["state"][0]

    new = people.client()
    where, state = await sign_in(new, sub="1", email="new@acme.example", name="New Person")
    assert where.endswith("/?sso=ok"), where
    me = ok(await new.get("/auth/me"))
    assert me["email"] == "new@acme.example"
    # A state works once.
    again = await new.get(
        "/auth/oidc/callback",
        params={"state": state, "code": "abc"},
        follow_redirects=False,
    )
    assert "sso_error=sso_state" in again.headers["location"]

    for who, code in (
        ({"sub": "2", "email": s.maker.email}, "sso_domain"),
        ({"sub": "3", "email": "x@acme.example", "email_verified": False}, "sso_email_unverified"),
    ):
        where, _ = await sign_in(people.client(), **who)
        assert f"sso_error={code}" in where, where
    where, _ = await sign_in(people.client(), nonce="forged", sub="4", email="y@acme.example")
    assert "sso_invalid_token" in where
    # The same address under another subject is an existing account: never linked by email.
    where, _ = await sign_in(people.client(), sub="other", email="new@acme.example")
    assert "sso_link_required" in where
    # Once the account joins another organisation, this provider may no longer open it.
    e = await studio(people, "evil", (9, 8, 7))
    new.headers.update({"X-Rune-CSRF": "1"})
    new.id = me["id"]
    new.email = me["email"]
    await join(e.owner, e.org, new, "viewer")
    where, _ = await sign_in(people.client(), sub="1", email="new@acme.example")
    assert "sso_other_organisations" in where

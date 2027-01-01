"""Plans, billing events, metrics, shared rate limits and onboarding."""

import asyncio
import hashlib
import hmac
import json
import re
import time
from pathlib import Path
from urllib.parse import parse_qs

import httpx
import pytest
import yaml
from sqlalchemy import text

from app.billing import stripe
from app.main import create_app
from app.repositories import queue as queue_repo
from app.repositories import rate as rate_repo
from tests.integration.biz import make_org, make_workspace, ok, png, upload_resource
from tests.integration.conftest import make_client
from tests.integration.prod import studio

pytestmark = pytest.mark.integration

MONITORING = Path(__file__).resolve().parents[3] / "infrastructure" / "monitoring"
WEBHOOK_KEY = "w" * 32  # signs the local fake's events


async def test_limits_hold_under_concurrency_and_never_block_reading(people, app):
    owner = await people.make("owner")
    org = await make_org(owner, "small")
    base = f"/orgs/{org}"
    ws = await make_workspace(owner, org, "w")
    asset = await upload_resource(owner, org, png(), workspace_id=ws)
    app.state.settings.default_plan = "free"
    results = await asyncio.gather(
        *(owner.post(f"{base}/clients", json={"name": f"c{i}"}) for i in range(8))
    )
    assert sorted(r.status_code for r in results) == [201] * 3 + [402] * 5
    error = next(r for r in results if r.status_code == 402).json()["error"]
    assert error["code"] == "plan_limit"
    assert error["details"] == {"plan": "free", "limit": "clients", "used": 3, "max": 3}

    invites = [
        await owner.post(f"{base}/invitations", json={"email": f"p{i}@x.example", "role": "viewer"})
        for i in range(3)
    ]
    assert [r.status_code for r in invites] == [201, 201, 402]
    r = await owner.post(f"{base}/api-keys", json={"name": "k", "scopes": ["jobs:read"]})
    assert r.status_code == 402
    plan = ok(await owner.get(f"{base}/plan"))
    assert plan["plan"] == "free" and plan["usage"]["clients"] == {"used": 3, "max": 3}
    assert plan["billing"]["configured"] is False
    # Over the limit (a downgrade): reading and downloading still work.
    ok(await owner.get(f"{base}/clients"))
    ok(await owner.get(f"{base}/resources"))
    content = await owner.get(f"{base}/resources/{asset['id']}/download")
    assert content.status_code == 200
    r = await owner.post(f"{base}/billing/checkout", json={"plan": "team"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_configured"
    r = await people.client().post("/billing/webhook", content=b"{}")
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_configured"


def _event(number: int, created: int, kind: str, obj: dict) -> bytes:
    return json.dumps(
        {"id": f"evt_{number}", "created": created, "type": kind, "data": {"object": obj}}
    ).encode()


async def _send(client, body: bytes, key: str = WEBHOOK_KEY, at: float | None = None):
    stamp = int(at or time.time())
    signed = hmac.new(key.encode(), f"{stamp}.".encode() + body, hashlib.sha256).hexdigest()
    return await client.post(
        "/billing/webhook", content=body, headers={"Stripe-Signature": f"t={stamp},v1={signed}"}
    )


async def test_billing_events_are_verified_idempotent_and_order_tolerant(people, app, monkeypatch):
    settings = app.state.settings
    settings.default_plan = "free"
    settings.stripe_secret_key = "local-fake"
    settings.stripe_webhook_secret = WEBHOOK_KEY
    settings.stripe_price_team = "price_team"
    calls: list[tuple[str, dict]] = []

    def fake(request: httpx.Request) -> httpx.Response:
        calls.append((request.url.path, parse_qs(request.content.decode())))
        return httpx.Response(200, json={"url": "https://pay.example/session"})

    monkeypatch.setattr(stripe, "transport", httpx.MockTransport(fake))
    owner = await people.make("owner")
    org = await make_org(owner, "paying")
    base = f"/orgs/{org}"
    assert ok(await owner.post(f"{base}/billing/checkout", json={"plan": "team"}))["url"]
    path, form = calls[-1]
    assert path == "/v1/checkout/sessions" and form["client_reference_id"] == [org]
    r = await owner.post(f"{base}/billing/checkout", json={"plan": "business"})
    assert r.status_code == 422  # no price configured for it
    assert (await owner.post(f"{base}/billing/portal")).status_code == 409

    hook = people.client()
    now = int(time.time())
    subscription = {
        "id": "sub_1",
        "customer": "cus_1",
        "status": "active",
        "metadata": {"org_id": org},
        "current_period_end": now + 86400,
        "items": {"data": [{"price": {"id": "price_team"}}]},
    }
    created = _event(1, now, "customer.subscription.created", subscription)
    assert (await _send(hook, created, key="x" * 32)).status_code == 400
    assert (await _send(hook, created, at=now - 3600)).status_code == 400
    assert (await _send(hook, created)).status_code == 204

    async def state() -> tuple[str, str]:
        view = ok(await owner.get(f"{base}/plan"))
        return view["plan"], view["billing"]["status"]

    assert await state() == ("team", "active")
    assert ok(await owner.post(f"{base}/billing/portal"))["url"]
    failed = _event(2, now + 10, "invoice.payment_failed", {"customer": "cus_1"})
    assert (await _send(hook, failed)).status_code == 204
    assert await state() == ("team", "past_due")  # grace period
    assert ok(await owner.get(f"{base}/plan"))["billing"]["grace_until"]
    # A repeat and a late, older event change nothing.
    assert (await _send(hook, created)).status_code == 204
    stale = _event(3, now - 100, "customer.subscription.updated", subscription)
    assert (await _send(hook, stale)).status_code == 204
    assert await state() == ("team", "past_due")
    ended = {**subscription, "status": "canceled", "ended_at": now - 1}
    assert (
        await _send(hook, _event(4, now + 20, "customer.subscription.deleted", ended))
    ).status_code == 204
    assert await state() == ("free", "canceled")


async def test_metrics_are_off_unless_configured(people, app):
    client = people.client()
    assert (await client.get("/metrics")).status_code == 404
    app.state.settings.metrics_token = "m" * 24
    assert (await client.get("/metrics")).status_code == 401
    await client.get("/health")
    r = await client.get("/metrics", headers={"Authorization": f"Bearer {'m' * 24}"})
    assert r.status_code == 200
    assert 'rune_http_requests_total{method="GET",route="/health",status="200"}' in r.text
    assert "rune_queue_waiting_jobs" in r.text and "rune_queue_failed_jobs 0" in r.text
    assert "rune_queue_oldest_seconds 0" in r.text


async def test_the_oldest_job_is_measured_from_when_it_was_due(app):
    async def depth(sql: str) -> tuple[int, int, int]:
        async with app.state.engine.begin() as conn:
            await conn.execute(text("DELETE FROM jobs_queue"))
            await conn.execute(text(f"INSERT INTO jobs_queue (id, kind, payload, {sql}"))
        async with app.state.session_factory() as session:
            return await queue_repo.depth(session)

    row = "VALUES (gen_random_uuid(), 'x', '{}',"
    waiting, failed, overdue = await depth(f"run_at) {row} now() - interval '700s')")
    assert (waiting, failed) == (1, 0) and 700 <= overdue < 760
    assert await depth(f"run_at) {row} now() + interval '1h')") == (1, 0, 0)
    # Somebody is at it: a long job is not a queue that stands still. A dead worker's job is.
    long = f"run_at, locked_at) {row} now() - interval '1h', now() - interval"
    assert await depth(f"{long} '1 min')") == (1, 0, 0)
    assert (await depth(f"{long} '9 min')"))[2] >= 3600
    done = f"run_at, failed_at) {row} now() - interval '1h', now())"
    assert await depth(done) == (0, 1, 0)


async def test_the_dashboard_and_the_alerts_ask_only_for_what_is_measured(people, app):
    """A renamed counter would make an alert silent for ever."""
    client = people.client()
    app.state.settings.metrics_token = "m" * 24
    await client.get("/health")
    r = await client.get("/metrics", headers={"Authorization": f"Bearer {'m' * 24}"})
    measured = {
        name: set(re.findall(r'(\w+)="', labels))
        for name, labels in re.findall(r"^(rune_\w+)(?:\{(.*)\})? ", r.text, re.M)
    }
    measured["up"] = {"job", "instance"}  # Prometheus's own
    [group] = yaml.safe_load((MONITORING / "alerts.yml").read_text(encoding="utf-8"))["groups"]
    panels = json.loads((MONITORING / "dashboard.json").read_text(encoding="utf-8"))["panels"]
    asked = {f"alert {rule['alert']}": rule["expr"] for rule in group["rules"]}
    asked |= {f"{p['title']} {t['refId']}": t["expr"] for p in panels for t in p["targets"]}
    assert len(group["rules"]) >= 5 and len(panels) >= 9
    words = {"sum", "rate", "by", "and", "or", "increase", "max", "min", "delta", "topk", "vector"}
    for where, expr in asked.items():
        plain = re.sub(r'"[^"]*"|\[\w+\]', "", expr)
        labels = set(re.findall(r"(\w+)\s*[=!]~?", plain))
        for some in re.findall(r"by \(([^)]*)\)", plain):
            labels |= set(re.findall(r"\w+", some))
        names = set(re.findall(r"[a-z_]\w*", plain)) - words - labels
        assert names, where
        assert names <= measured.keys(), f"{where}: {names - measured.keys()}"
        for name in names:
            assert labels <= measured[name], f"{where}: {labels} of {name}"


async def test_rate_limits_are_shared_between_processes(db_settings, app):
    settings = db_settings.model_copy(
        update={
            "rate_limit_enabled": True,
            "rate_limit_backend": "postgres",
            "rate_limit_auth_per_minute": 4,
        }
    )
    first, second = create_app(settings), create_app(settings)
    body = {"email": "nobody@example.com", "password": "not-the-password"}
    headers = {"X-Rune-CSRF": "1"}
    try:
        statuses = []
        async with make_client(first) as a, make_client(second) as b:
            for client in (a, b, a, b, a, b):
                r = await client.post("/auth/login", json=body, headers=headers)
                statuses.append(r.status_code)
        assert statuses == [401] * 4 + [429] * 2
        # Cost of one shared check, printed for the record (pytest -s).
        started = time.perf_counter()
        for _ in range(200):
            await rate_repo.hit(app.state.engine, "measure", 10_000)
        average = (time.perf_counter() - started) / 200 * 1000
        print(f"\nshared rate limit check: {average:.2f} ms average over 200")
        assert average < 100
    finally:
        await first.state.engine.dispose()
        await second.state.engine.dispose()


async def test_onboarding_is_derived_from_data(people):
    s = await studio(people)
    view = ok(await s.owner.get(f"{s.base}/onboarding"))
    done = {step["id"]: step["done"] for step in view["organisation"]}
    assert done["client"] and done["teammate"] and done["project"] and done["resource"]
    assert not done["job"] and not done["delivery"] and view["complete"] is False
    assert {step["id"] for step in view["you"]} == {"verify_email", "two_step"}
    other = await people.make("stranger")
    assert (await other.get(f"{s.base}/onboarding")).status_code == 404
    assert (await other.get(f"{s.base}/plan")).status_code == 404

"""Durable queue, email delivery, activity and notifications."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.email import adapter
from app.email.jobs import queue_email
from app.services import queue
from tests.integration.biz import join, make_org, ok, run_jobs

pytestmark = pytest.mark.integration


async def _enqueue(app, kind, payload=None, **kw):
    async with app.state.session_factory() as session, session.begin():
        return await queue.enqueue(session, kind, payload or {}, **kw)


async def _job(app, job_id):
    async with app.state.engine.connect() as conn:
        result = await conn.execute(text("SELECT * FROM jobs_queue WHERE id = :i"), {"i": job_id})
        return result.mappings().one()


async def _make_due(app):
    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE jobs_queue SET run_at = now() - interval '1s'"))


async def test_retries_with_backoff_then_gives_up(app, monkeypatch):
    calls = []

    async def flaky(ctx, payload):
        calls.append(payload)
        raise ConnectionError("secret@example.com refused")

    monkeypatch.setitem(queue.HANDLERS, "test.flaky", flaky)
    job_id = await _enqueue(app, "test.flaky", {"n": 1}, max_attempts=3)
    assert await run_jobs(app) == 1  # backoff: not due again yet
    job = await _job(app, job_id)
    assert job["attempts"] == 1 and job["last_error"] == "ConnectionError"
    assert job["run_at"] > datetime.now(UTC)
    for _ in range(2):
        await _make_due(app)
        await run_jobs(app)
    job = await _job(app, job_id)
    assert len(calls) == 3 and job["failed_at"] and job["payload"] == {}
    await _make_due(app)
    assert await run_jobs(app) == 0
    assert queue.backoff(1) < queue.backoff(2) <= queue.backoff(30) == timedelta(hours=1)


async def test_concurrent_workers_run_each_job_once(app, monkeypatch):
    seen = []

    async def record(ctx, payload):
        await asyncio.sleep(0.05)
        seen.append(payload["n"])

    monkeypatch.setitem(queue.HANDLERS, "test.record", record)
    for n in range(8):
        await _enqueue(app, "test.record", {"n": n})
    await asyncio.gather(*(run_jobs(app) for _ in range(3)))
    assert sorted(seen) == list(range(8))


async def test_future_stale_and_unknown_jobs(app, monkeypatch):
    done = []

    async def record(ctx, payload):
        done.append(1)

    monkeypatch.setitem(queue.HANDLERS, "test.record", record)
    await _enqueue(app, "test.record", run_at=datetime.now(UTC) + timedelta(hours=1))
    assert await run_jobs(app) == 0
    stale = await _enqueue(app, "test.record")
    async with app.state.engine.begin() as conn:  # a worker died holding it
        await conn.execute(
            text("UPDATE jobs_queue SET locked_at = now() - interval '1h' WHERE id = :i"),
            {"i": stale},
        )
    assert await run_jobs(app) == 1 and done == [1]
    unknown = await _enqueue(app, "test.nobody")
    await run_jobs(app)
    assert (await _job(app, unknown))["last_error"] == "LookupError"


async def test_job_is_not_queued_when_the_transaction_rolls_back(app):
    with pytest.raises(RuntimeError):
        async with app.state.session_factory() as session, session.begin():
            await queue.enqueue(session, "test.x", {})
            raise RuntimeError("boom")
    assert await run_jobs(app) == 0


async def test_smtp_delivery(app, monkeypatch):
    sent = []

    class FakeSmtp:
        def __init__(self, host, port, timeout):
            assert (host, port) == ("mail.test", 587)

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def starttls(self, context):
            sent.append("tls")

        def login(self, user, password):
            sent.append(user)

        def send_message(self, message):
            sent.append(message)

    monkeypatch.setattr(adapter.smtplib, "SMTP", FakeSmtp)
    settings = app.state.settings.model_copy(
        update={"smtp_host": "mail.test", "smtp_from": "r@example.com", "smtp_username": "u",
                "smtp_password": "p"}
    )  # fmt: skip
    async with app.state.session_factory() as session, session.begin():
        assert await queue_email(session, settings, "to@example.com", "Hi", "Body")
    assert await queue.drain(settings, app.state.session_factory) == 1
    assert sent[0] == "tls" and sent[1] == "u" and sent[2]["To"] == "to@example.com"


async def test_production_without_smtp_says_so(people, app):
    ann = await people.make("ann")
    app.state.settings.app_env = "prod"
    r = await people.client().post("/auth/password/forgot", json={"email": ann.email})
    assert r.status_code == 503 and r.json()["error"]["code"] == "email_not_configured"
    assert ok(await ann.post("/auth/email/verify/request"), 202) == {"queued": False}
    org = await make_org(ann)
    made = ok(await ann.post(f"/orgs/{org}/invitations", json={"email": "z@example.com"}), 201)
    assert made["email_queued"] is False and made["token"]


async def test_capabilities(people):
    body = ok(await people.client().get("/capabilities"))
    assert body == {
        "sign_ups": "open",
        "sign_up_domains": [],
        "deleted_keep_days": 30,
        "email": False,
        "billing": False,
        "storage": "local",
        "max_upload_bytes": 25 * 1024 * 1024,
        "publishing": False,
        "legal": {"privacy": "", "terms": "", "contact": ""},
        "app_url": "http://localhost:5173",
        "push_key": None,
    }


async def test_notifications_and_activity_paging(people):
    ann, bob, eve = [await people.make(n) for n in ("ann", "bob", "eve")]
    org = await make_org(ann)
    await join(ann, org, bob, "creator")
    mine = ok(await ann.get("/notifications?unread=true"))["items"]
    assert [n["kind"] for n in mine] == ["invitation.accepted"]
    nid = mine[0]["id"]
    assert (await eve.post(f"/notifications/{nid}/read")).status_code == 404
    assert (await eve.post(f"/notifications/{uuid.uuid4()}/read")).status_code == 404
    assert ok(await ann.post(f"/notifications/{nid}/read"))["read_at"]
    assert ok(await ann.get("/notifications?unread=true"))["items"] == []

    ok(await ann.patch(f"/orgs/{org}/members/{bob.id}", json={"role": "viewer"}))
    assert ok(await bob.get("/notifications"))["items"][0]["kind"] == "member.updated"
    assert (await bob.post("/notifications/read-all")).status_code == 204
    assert ok(await bob.get("/notifications?unread=true"))["items"] == []
    assert (await ann.delete(f"/orgs/{org}/members/{bob.id}")).status_code == 204
    assert ok(await bob.get("/notifications"))["items"] == []  # gone with the membership

    first = ok(await ann.get(f"/orgs/{org}/activity?limit=2"))
    second = ok(await ann.get(f"/orgs/{org}/activity?limit=50&cursor={first['next_cursor']}"))
    verbs = [e["verb"] for e in first["items"] + second["items"]]
    assert verbs[:2] == ["member.removed", "member.updated"]
    assert verbs[-1] == "organisation.created" and len(verbs) == 5
    assert (await ann.get(f"/orgs/{org}/activity?cursor=!!")).status_code == 400

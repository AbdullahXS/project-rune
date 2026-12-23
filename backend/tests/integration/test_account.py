"""Email verification, password recovery, sessions, MFA, export and erasure."""

import email
import re
import time

import pytest
from sqlalchemy import text

from app.core import totp
from tests.integration.biz import join, make_org, make_project, make_workspace, ok, run_jobs
from tests.integration.conftest import CSRF, PASSWORD

pytestmark = pytest.mark.integration

NEW_PASSWORD = "brand-new-passphrase"


def mails(app, to: str) -> list[str]:
    box = app.state.settings.var_dir / "outbox"
    found = []
    for path in sorted(box.glob("*.eml"), key=lambda p: p.stat().st_mtime_ns):
        message = email.message_from_bytes(path.read_bytes())
        if message["To"] == to:
            found.append(message.get_payload(decode=True).decode())
    return found


def token_in(body: str) -> str:
    return re.search(r"token=([A-Za-z0-9_-]+)", body).group(1)


async def login(client, address: str, password: str = PASSWORD, **extra):
    return await client.post("/auth/login", json={"email": address, "password": password, **extra})


async def test_email_verification(people, app):
    ann = await people.make("ann")
    assert ok(await ann.get("/auth/me"))["email_verified"] is False
    await run_jobs(app)
    token = token_in(mails(app, ann.email)[0])
    anonymous = people.client()
    assert (await anonymous.post("/auth/email/verify", json={"token": token})).status_code == 204
    assert ok(await ann.get("/auth/me"))["email_verified"] is True
    assert (await anonymous.post("/auth/email/verify", json={"token": token})).status_code == 400
    assert ok(await ann.post("/auth/email/verify/request"), 202) == {"queued": False}


async def test_password_reset_reveals_nothing_and_revokes_sessions(people, app):
    ann = await people.make("ann")
    anonymous = people.client()
    known = await anonymous.post("/auth/password/forgot", json={"email": ann.email})
    unknown = await anonymous.post("/auth/password/forgot", json={"email": "no@example.com"})
    assert (known.status_code, known.json()) == (unknown.status_code, unknown.json())
    assert known.status_code == 202
    async with app.state.engine.connect() as conn:
        queued = await conn.scalar(text("SELECT string_agg(payload::text, '') FROM jobs_queue"))
    assert ann.email not in queued and "no@example.com" not in queued
    await run_jobs(app)
    assert mails(app, "no@example.com") == []
    token = token_in(mails(app, ann.email)[-1])
    body = {"token": token, "password": NEW_PASSWORD}
    assert (await anonymous.post("/auth/password/reset", json=body)).status_code == 204
    assert (await anonymous.post("/auth/password/reset", json=body)).status_code == 400
    assert (await ann.get("/auth/me")).status_code == 401  # access token dies at once
    assert (await ann.post("/auth/refresh")).status_code == 401
    assert (await login(anonymous, ann.email)).status_code == 401
    ok(await login(anonymous, ann.email, NEW_PASSWORD))


async def test_expired_reset_token(people, app):
    ann = await people.make("ann")
    anonymous = people.client()
    await anonymous.post("/auth/password/forgot", json={"email": ann.email})
    await run_jobs(app)
    token = token_in(mails(app, ann.email)[-1])
    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE email_tokens SET expires_at = now() - interval '1s'"))
    body = {"token": token, "password": NEW_PASSWORD}
    assert (await anonymous.post("/auth/password/reset", json=body)).status_code == 400


async def test_sessions_and_password_change(people):
    ann = await people.make("ann")
    laptop, phone = people.client(), people.client()
    ok(await login(laptop, ann.email))
    ok(await login(phone, ann.email))
    sessions = ok(await ann.get("/auth/sessions"))
    assert len(sessions) == 3 and sum(s["current"] for s in sessions) == 1
    theirs = next(s for s in ok(await laptop.get("/auth/sessions")) if s["current"])["id"]
    assert (await ann.delete(f"/auth/sessions/{theirs}")).status_code == 204
    assert (await laptop.get("/auth/me")).status_code == 401
    assert (await ann.delete(f"/auth/sessions/{theirs}")).status_code == 404
    eve = await people.make("eve")
    mine = ok(await ann.get("/auth/sessions"))[0]["id"]
    assert (await eve.delete(f"/auth/sessions/{mine}")).status_code == 404

    wrong = {"current_password": "nope-nope-nope", "new_password": NEW_PASSWORD}
    assert (await ann.post("/auth/password/change", json=wrong)).status_code == 403
    right = {"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    assert (await ann.post("/auth/password/change", json=right)).status_code == 204
    ok(await ann.get("/auth/me"))
    assert (await phone.get("/auth/me")).status_code == 401
    assert (await ann.delete("/auth/sessions")).status_code == 204


async def _enable_mfa(actor):
    setup = ok(await actor.post("/auth/mfa/setup", json={"password": PASSWORD}))
    assert setup["otpauth_uri"].startswith("otpauth://totp/")
    step = int(time.time()) // totp.PERIOD
    code = totp.code_at(setup["secret"], step)
    codes = ok(await actor.post("/auth/mfa/enable", json={"code": code}))["recovery_codes"]
    return setup["secret"], code, codes


async def test_mfa_login_replay_and_recovery_codes(people, app):
    ann = await people.make("ann")
    secret, used_code, recovery = await _enable_mfa(ann)
    async with app.state.engine.connect() as conn:
        stored = await conn.scalar(text("SELECT secret_encrypted FROM user_mfa"))
        hashes = await conn.scalar(text("SELECT string_agg(code_hash, '') FROM recovery_codes"))
    assert secret not in stored and recovery[0].replace("-", "") not in hashes

    device = people.client()
    r = await login(device, ann.email)
    assert r.status_code == 401 and r.json()["error"]["code"] == "mfa_required"
    assert "set-cookie" not in r.headers
    challenge = r.json()["error"]["details"]["mfa_token"]
    bearer = {"Authorization": f"Bearer {challenge}"}
    assert (await device.get("/auth/me", headers=bearer)).status_code == 401  # not a session

    async def verify(code):
        body = {"mfa_token": challenge, "code": code}
        return await device.post("/auth/mfa/verify", json=body)

    assert (await verify(used_code)).status_code == 401  # replay
    fresh = totp.code_at(secret, int(time.time()) // totp.PERIOD + 1)
    ok(await verify(fresh))
    ok(await device.get("/auth/me"))
    ok(await verify(recovery[0].upper()))
    assert (await verify(recovery[0])).status_code == 401  # single use
    assert ok(await ann.get("/auth/mfa")) == {"enabled": True, "recovery_codes_left": 9}

    desktop = await verify(recovery[1])
    assert ok(desktop)["access_token"] is None
    body = {"mfa_token": challenge, "code": recovery[2], "client": "desktop"}
    assert ok(await device.post("/auth/mfa/verify", json=body))["access_token"]

    off = {"password": PASSWORD, "code": recovery[3]}
    assert (await ann.post("/auth/mfa/disable", json=off)).status_code == 204
    ok(await login(people.client(), ann.email))


async def test_mfa_locks_after_repeated_failures(people):
    ann = await people.make("ann")
    _, _, recovery = await _enable_mfa(ann)
    device = people.client()
    challenge = (await login(device, ann.email)).json()["error"]["details"]["mfa_token"]
    codes = []
    for _ in range(5):
        body = {"mfa_token": challenge, "code": "000000x"}
        codes.append((await device.post("/auth/mfa/verify", json=body)).status_code)
    assert codes == [401] * 5
    body = {"mfa_token": challenge, "code": recovery[0]}
    r = await device.post("/auth/mfa/verify", json=body)
    assert r.status_code == 429 and r.json()["error"]["code"] == "mfa_locked"


async def test_export_and_delete_account(people, app):
    ann, bob = await people.make("ann"), await people.make("bob")
    org = await make_org(ann)
    ok(await ann.post("/projects", json={"name": "private"}), 201)
    await join(ann, org, bob, "creator")
    ws = await make_workspace(ann, org, "W")
    shared = await make_project(bob, org, ws, "bobs")

    export = ok(await ann.get("/account/export"))
    assert export["profile"]["email"] == ann.email
    assert [p["name"] for p in export["projects"]] == ["private"]
    assert "password_hash" not in str(export)

    r = await ann.post("/account/delete", json={"password": PASSWORD})
    assert r.status_code == 409 and r.json()["error"]["code"] == "sole_owner"
    assert r.json()["error"]["details"]["organisations"][0]["id"] == org
    assert (await bob.post("/account/delete", json={"password": "wrong-wrong"})).status_code == 403
    assert (await bob.post("/account/delete", json={"password": PASSWORD})).status_code == 204
    assert (await bob.client.get("/auth/me", headers=CSRF)).status_code == 401
    assert (await login(people.client(), bob.email)).status_code == 401
    # The organisation keeps its work; the person is gone from it.
    ok(await ann.get(f"/projects/{shared['id']}"))
    assert [m["user_id"] for m in ok(await ann.get(f"/orgs/{org}/members"))] == [ann.id]
    async with app.state.engine.connect() as conn:
        left = await conn.scalar(
            text("SELECT count(*) FROM users WHERE email = :e"), {"e": bob.email}
        )
    assert left == 0
    # The address is free again.
    await people.make("bob")

    assert (await ann.delete(f"/orgs/{org}")).status_code == 204
    assert (await ann.post("/account/delete", json={"password": PASSWORD})).status_code == 204

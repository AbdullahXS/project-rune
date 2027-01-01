"""Who may make an account; the security log; recent sign-ins (B7, B10)."""

import re
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.core.config import Settings
from app.services import periodic
from tests.conftest import TEST_SECRET
from tests.integration.biz import PASSWORD, join, make_org, ok
from tests.integration.prod import studio
from tests.integration.test_account import login
from tests.integration.test_password_guessing import later

pytestmark = pytest.mark.integration
CSRF = {"X-Rune-CSRF": "1"}


async def sign_up(client, email: str, **extra):
    body = {"email": email, "password": PASSWORD, "display_name": "New", **extra}
    return await client.post("/auth/register", json=body, headers=CSRF)


def code(reply) -> str:
    return reply.json()["error"]["code"]


async def test_only_with_an_invitation(people, app, monkeypatch):
    monkeypatch.setattr(app.state.settings, "sign_ups", "invited")
    fresh = people.client()
    # A new server lets its first person in, and says so.
    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE users SET deleted_at = now() WHERE deleted_at IS NULL"))
    assert ok(await fresh.get("/capabilities"))["sign_ups"] == "open"
    owner = await people.make("first")
    assert ok(await fresh.get("/capabilities"))["sign_ups"] == "invited"

    refused = await sign_up(fresh, "new@example.org")
    assert refused.status_code == 403 and code(refused) == "sign_up_invited"
    org = await make_org(owner)
    invited = ok(
        await owner.post(
            f"/orgs/{org}/invitations", json={"email": "new@example.org", "role": "viewer"}
        ),
        201,
    )
    token = invited["token"]
    # Somebody else's invitation, and a made-up one, open nothing.
    assert (await sign_up(fresh, "other@example.org", invitation=token)).status_code == 403
    assert (await sign_up(fresh, "new@example.org", invitation="x" * 43)).status_code == 403
    assert (await sign_up(fresh, "New@example.org", invitation=token)).status_code == 201
    # A withdrawn one does not either.
    second = ok(
        await owner.post(
            f"/orgs/{org}/invitations", json={"email": "two@example.org", "role": "viewer"}
        ),
        201,
    )
    r = await owner.delete(f"/orgs/{org}/invitations/{second['id']}")
    assert r.status_code == 204
    r = await sign_up(people.client(), "two@example.org", invitation=second["token"])
    assert r.status_code == 403


async def test_mail_domains_have_to_be_confirmed(people, app, monkeypatch):
    await people.make("first")
    monkeypatch.setattr(app.state.settings, "sign_ups", "domains")
    monkeypatch.setattr(app.state.settings, "sign_up_domains", "Studio.example, @other.example")
    fresh = people.client()
    known = ok(await fresh.get("/capabilities"))
    assert known["sign_up_domains"] == ["other.example", "studio.example"]
    for stranger in ("a@example.org", "a@evil-studio.example", "a@studio.example.org"):
        assert code(await sign_up(fresh, stranger)) == "sign_up_domain"

    # Knowing the domain is not enough: the address has to be somebody's.
    reply = await sign_up(fresh, "ann@studio.example")
    assert reply.status_code == 403 and code(reply) == "email_unconfirmed"
    assert "set-cookie" not in reply.headers
    reply = await login(fresh, "ann@studio.example")
    assert reply.status_code == 403 and code(reply) == "email_unconfirmed"
    async with app.state.engine.connect() as conn:
        waiting = await conn.scalar(
            text("SELECT count(*) FROM jobs_queue WHERE kind LIKE '%mail%'")
        )
    assert waiting >= 2  # sent again when somebody tries to sign in
    async with app.state.engine.begin() as conn:
        await conn.execute(
            text("UPDATE users SET email_verified_at = now() WHERE email = 'ann@studio.example'")
        )
    ok(await login(fresh, "ann@studio.example"))


def test_domains_need_mail_to_confirm_them():
    values = {
        "app_env": "prod", "jwt_secret": TEST_SECRET, "sign_ups": "domains", "_env_file": None,
    }  # fmt: skip
    with pytest.raises(ValueError, match="SIGN_UPS=domains"):
        Settings(**values, sign_up_domains="a.example")
    with pytest.raises(ValueError, match="SIGN_UPS=domains"):
        Settings(**values, smtp_host="mail", smtp_from="a@a.example")
    Settings(**values, sign_up_domains="a.example", smtp_host="mail", smtp_from="a@a.example")


async def test_everybody_sees_their_own_sign_ins(people, app):
    ann, bob = await people.make("ann"), await people.make("bob")
    device = people.client()
    body = {"email": ann.email, "password": "wrong password"}
    headers = {**CSRF, "User-Agent": "Mozilla/5.0 Test"}
    assert (await device.post("/auth/login", json=body, headers=headers)).status_code == 401
    ok(await login(device, ann.email))
    seen = ok(await ann.get("/auth/sign-ins"))
    assert [(s["ok"], s["method"]) for s in seen[:2]] == [(True, "password"), (False, "password")]
    assert seen[1]["user_agent"] == "Mozilla/5.0 Test"
    assert seen[1]["network"] == "127.0.0.0/24"
    assert all(s["ok"] for s in ok(await bob.get("/auth/sign-ins")))
    assert (await people.client().get("/auth/sign-ins")).status_code == 401
    assert ok(await ann.get("/account/export"))["sign_ins"]
    # Somebody hammering on an account cannot fill the database, even with patience for each wait.
    for _ in range(25):
        await later(app, 301)
        await device.post("/auth/login", json=body, headers=headers)
    assert sum(not s["ok"] for s in ok(await ann.get("/auth/sign-ins"))) == 20


async def test_the_owner_reads_what_happened(people, app):
    s = await studio(people)
    other = await studio(people, "other")
    target = await people.make("late")
    await join(s.owner, s.org, target, "viewer")
    ok(await s.owner.patch(f"{s.base}/members/{target.id}", json={"role": "creator"}))
    ok(await login(people.client(), target.email))
    r = await s.owner.delete(f"{s.base}/members/{target.id}")
    assert r.status_code == 204
    page = ok(await s.owner.get(f"{s.base}/security-log?limit=4"))
    newest = [(e["kind"], e["object_id"]) for e in page["items"][:3]]
    assert newest == [
        ("member.removed", target.id),
        ("member.signed_in", target.id),
        ("member.updated", target.id),
    ]
    assert page["items"][2]["meta"] == {"role": "creator"} and page["items"][2]["object_name"]
    # A sign-in says that, not from where.
    assert page["items"][1]["meta"] == {"method": "password"}
    more = ok(await s.owner.get(f"{s.base}/security-log?limit=4&cursor={page['next_cursor']}"))
    assert not {e["id"] for e in more["items"]} & {e["id"] for e in page["items"]}
    only = ok(await s.owner.get(f"{s.base}/security-log?kind=member.removed"))["items"]
    assert [e["kind"] for e in only] == ["member.removed"]
    whole = str(ok(await s.owner.get(f"{s.base}/security-log?limit=200")))
    assert not re.search(r"@|token|127\.0", whole)
    # Owners only, and only their own.
    assert (await s.maker.get(f"{s.base}/security-log")).status_code == 403
    assert (await other.owner.get(f"{s.base}/security-log")).status_code == 404
    theirs = str(ok(await other.owner.get(f"{other.base}/security-log?limit=200")))
    assert target.id not in theirs


async def test_nobody_in_an_organisation_can_change_the_log(people, app):
    s = await studio(people)
    for change in ("UPDATE security_log SET kind = 'x'", "DELETE FROM security_log"):
        with pytest.raises(DBAPIError, match="permission denied"):
            async with app.state.engine.begin() as conn:
                await conn.execute(text("SET LOCAL ROLE rune_app"))
                await conn.execute(text("SELECT set_config('app.org_id', :o, true)"), {"o": s.org})
                await conn.execute(text(change))
    with pytest.raises(DBAPIError, match="permission denied"):
        async with app.state.engine.begin() as conn:
            await conn.execute(text("SET LOCAL ROLE rune_app"))
            await conn.execute(text("SELECT * FROM sign_ins"))
    # It is kept for a year, sign-ins for 90 days.
    now = datetime.now(UTC)
    await periodic.tick(app.state.settings, app.state.session_factory, now + timedelta(days=91))
    assert ok(await s.owner.get("/auth/sign-ins")) == []
    assert ok(await s.owner.get(f"{s.base}/security-log"))["items"]
    await periodic.tick(app.state.settings, app.state.session_factory, now + timedelta(days=366))
    assert ok(await s.owner.get(f"{s.base}/security-log"))["items"] == []

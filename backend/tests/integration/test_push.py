"""Notices while Rune is closed: for one browser, off until asked for, ended by signing out."""

import json
import os
import uuid

import httpx
import pytest
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import text

from app.core import outbound, push_crypto
from app.services import queue
from app.services.push_service import MAX_BROWSERS
from tests.integration.biz import join, make_org, make_workspace, ok, run_jobs
from tests.integration.conftest import CSRF, PASSWORD
from tests.integration.prod import make_job, studio
from tests.push_browser import Browser

pytestmark = pytest.mark.integration

HOST = "https://push.example.net"


@pytest.fixture
def push(app, monkeypatch):
    """A server with a key, and a push service that answers what `push.status` says."""

    class Service:
        status = 201
        address = "93.184.216.34"
        down = False

        def __init__(self) -> None:
            self.calls: list[httpx.Request] = []

        def titles(self, browser: Browser) -> list[str]:
            return [json.loads(browser.read(c.content))["title"] for c in self.calls]

    service = Service()

    def answer(request: httpx.Request) -> httpx.Response:
        service.calls.append(request)
        if service.down:
            raise httpx.ConnectTimeout("no answer")
        return httpx.Response(service.status)

    async def resolve(host, port):
        return [service.address]

    monkeypatch.setattr(outbound, "resolve", resolve)
    monkeypatch.setattr(outbound, "transport", httpx.MockTransport(answer))
    app.state.settings.vapid_private_key = push_crypto.new_private_key()
    app.state.settings.vapid_subject = "mailto:ops@example.com"
    return service


async def switch_on(person, name: str) -> Browser:
    browser = Browser(ec.generate_private_key(ec.SECP256R1()), os.urandom(16))
    sent = await person.post("/push/browsers", json=browser.subscription(f"{HOST}/{name}"))
    ok(sent, 204)
    return browser


async def scalar(app, sql: str, **values):
    async with app.state.engine.begin() as conn:
        return await conn.scalar(text(sql), values)


async def devices(app) -> int:
    return int(await scalar(app, "SELECT count(*) FROM push_devices"))


async def due_now(app) -> None:
    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE jobs_queue SET run_at = now() WHERE done_at IS NULL"))


async def assign(s, title: str) -> None:
    """The maker is told; the owner, who did it, is not."""
    await make_job(s, title=title, assignee_ids=[s.maker.id])


async def test_off_on_and_off_again(people, app, push):
    s = await studio(people)
    await assign(s, "Before anybody asked")
    await run_jobs(app)
    assert push.calls == []

    key = ok(await s.maker.get("/capabilities"))["push_key"]
    assert key == push_crypto.public_key(app.state.settings.vapid_private_key)
    browser = await switch_on(s.maker, "maker")
    await assign(s, "Secret campaign")
    assert push.calls == []  # the request itself waits for nobody
    await run_jobs(app)
    [sent] = push.calls
    assert (sent.method, sent.url.host, sent.url.path) == ("POST", push.address, "/maker")
    assert sent.headers["host"] == "push.example.net" and sent.headers["ttl"] == "86400"
    assert sent.headers["content-encoding"] == "aes128gcm"
    assert sent.headers["authorization"].endswith(f"k={key}")
    assert b"Secret" not in sent.content
    # Only this, and nothing else, reaches a locked screen.
    notice = ok(await s.maker.get("/notifications"))["items"][0]
    assert json.loads(browser.read(sent.content)) == {
        "id": notice["id"], "title": "You were assigned to Secret campaign",
    }  # fmt: skip

    ok(await s.maker.post("/push/browsers/remove", json={"endpoint": f"{HOST}/maker"}), 204)
    assert await devices(app) == 0
    await assign(s, "After")
    await run_jobs(app)
    assert len(push.calls) == 1


async def test_what_people_wrote_stays_off_the_locked_screen(people, app, push):
    s = await studio(people)
    browser = await switch_on(s.maker, "maker")
    base = f"/projects/{s.project['id']}/comments"
    body = {"body": "The client is getting divorced", "mentions": [s.maker.id]}
    ok(await s.owner.post(base, json=body), 201)
    await run_jobs(app)
    [sent] = push.calls
    seen = browser.read(sent.content).decode()
    assert "Spring campaign" in seen and "divorced" not in seen
    assert ok(await s.maker.get("/notifications"))["items"][0]["body"] == body["body"]


async def test_without_a_key_there_is_nothing_to_switch_on(people, app, push):
    s = await studio(people)
    await run_jobs(app)
    await switch_on(s.maker, "maker")
    app.state.settings.vapid_private_key = None
    assert ok(await s.maker.get("/capabilities"))["push_key"] is None
    browser = Browser(ec.generate_private_key(ec.SECP256R1()), os.urandom(16))
    r = await s.maker.post("/push/browsers", json=browser.subscription(f"{HOST}/x"))
    assert r.status_code == 404 and r.json()["error"]["code"] == "push_not_configured"
    await assign(s, "Quiet")
    waiting = "SELECT count(*) FROM jobs_queue WHERE done_at IS NULL AND kind LIKE 'push%'"
    assert await scalar(app, waiting) == 0
    await run_jobs(app)
    assert push.calls == []


async def test_a_kind_somebody_switched_off_in_the_app_is_not_sent_either(people, app, push):
    s = await studio(people)
    browser = await switch_on(s.maker, "maker")
    off = {"job.assigned": {"in_app": False}}
    ok(await s.maker.put("/notifications/preferences", json=off))
    await assign(s, "Unwanted")
    job = await make_job(s, title="Poster")
    task = {"title": "Trim", "assignee_id": s.maker.id}
    ok(await s.owner.post(f"{s.base}/jobs/{job['id']}/tasks", json=task), 201)
    await run_jobs(app)
    assert push.titles(browser) == ["New task on Poster: Trim"]


async def test_what_was_read_meanwhile_is_not_sent(people, app, push):
    s = await studio(people)
    await switch_on(s.maker, "maker")
    await assign(s, "Seen at once")
    ok(await s.maker.post("/notifications/read-all"), 204)
    await run_jobs(app)
    assert push.calls == []


async def test_every_way_to_end_a_session_ends_its_notices(people, app, push):
    s = await studio(people)

    async def another_browser(name: str):
        client = people.client()
        body = {"email": s.maker.email, "password": PASSWORD}
        ok(await client.post("/auth/login", json=body))
        person = type(s.maker)(client, s.maker.id, s.maker.email)
        await switch_on(person, name)
        return person

    async def left() -> set[str]:
        async with app.state.engine.begin() as conn:
            rows = await conn.execute(text("SELECT endpoint FROM push_devices"))
            return {r[0].rpartition("/")[2] for r in rows}

    await switch_on(s.maker, "here")
    laptop = await another_browser("laptop")
    ok(await laptop.client.post("/auth/logout", headers=CSRF, json={}), 204)
    assert await left() == {"here"}

    await another_browser("lost")
    lost = next(d for d in ok(await s.maker.get("/auth/sessions")) if not d["current"])
    ok(await s.maker.delete(f"/auth/sessions/{lost['id']}"), 204)
    assert await left() == {"here"}

    await another_browser("one")
    await another_browser("two")
    ok(await s.maker.delete("/auth/sessions"), 204)
    assert await left() == {"here"}

    await another_browser("three")
    new = {"current_password": PASSWORD, "new_password": PASSWORD + "!"}
    ok(await s.maker.post("/auth/password/change", json=new), 204)
    assert await left() == {"here"}

    # A session that ran out was never signed out; the worker finds that.
    await assign(s, "Too late")
    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE refresh_tokens SET expires_at = now()"))
    await run_jobs(app)
    assert push.calls == [] and await left() == set()


async def test_a_deleted_account_leaves_no_browser(people, app, push):
    eve = await people.make("eve")
    await switch_on(eve, "eve")
    ok(await eve.post("/account/delete", json={"password": PASSWORD}), 204)
    assert await devices(app) == 0


async def test_the_next_person_on_the_same_browser_takes_it_over(people, app, push):
    s = await studio(people)
    await run_jobs(app)  # what the owner was told while it was set up
    shared = Browser(ec.generate_private_key(ec.SECP256R1()), os.urandom(16))
    row = shared.subscription(f"{HOST}/shared")
    ok(await s.maker.post("/push/browsers", json=row), 204)
    await assign(s, "On its way")  # to the maker, whose browser it was until now
    ok(await s.owner.post("/push/browsers", json=row), 204)
    assert await devices(app) == 1
    await run_jobs(app)
    assert push.calls == []
    # Nobody else can switch it off, and saying the same twice changes nothing.
    ok(await s.maker.post("/push/browsers/remove", json={"endpoint": row["endpoint"]}), 204)
    ok(await s.owner.post("/push/browsers", json=row), 204)
    assert await devices(app) == 1


async def test_people_and_organisations_are_kept_apart(people, app, push):
    s, other = await studio(people, "acme"), await studio(people, "evil")
    mine, theirs = await switch_on(s.maker, "mine"), await switch_on(other.maker, "theirs")
    await switch_on(s.guest, "guest")
    await assign(s, "Ours")
    await assign(other, "Yours")
    await run_jobs(app)
    by_path = {c.url.path: c for c in push.calls}
    assert by_path.keys() == {"/mine", "/theirs"}
    assert "Ours" in mine.read(by_path["/mine"].content).decode()
    assert "Yours" in theirs.read(by_path["/theirs"].content).decode()
    with pytest.raises(InvalidTag):  # another browser cannot open it
        theirs.read(by_path["/mine"].content)


async def test_nothing_more_from_an_organisation_somebody_left_or_that_is_gone(people, app, push):
    s = await studio(people)
    browser = await switch_on(s.maker, "maker")
    await assign(s, "Waiting")
    ok(await s.owner.delete(f"{s.base}/members/{s.maker.id}"), 204)
    await run_jobs(app)
    assert push.calls == []

    home = await make_org(s.maker, "Own")
    space = await make_workspace(s.maker, home, "w")
    pal = await join(s.maker, home, await people.make("pal"), "creator", [space], "edit")
    await run_jobs(app)
    assert push.titles(browser) == ["Your invitation to Own was accepted"]
    ok(await s.maker.patch(f"/orgs/{home}/members/{pal.id}", json={"role": "viewer"}))
    await switch_on(pal, "pal")
    async with app.state.engine.begin() as conn:
        await conn.execute(
            text("UPDATE organisations SET deleted_at = now() WHERE id = :i"), {"i": home}
        )
    await run_jobs(app)
    assert len(push.calls) == 1


@pytest.mark.parametrize("status", [404, 410])
async def test_a_dead_address_is_forgotten(people, app, push, status):
    s = await studio(people)
    await switch_on(s.maker, "dead")
    push.status = status
    await assign(s, "One")
    await run_jobs(app)
    assert len(push.calls) == 1 and await devices(app) == 0


async def test_a_service_that_is_down_is_asked_again_but_not_for_ever(people, app, push):
    s = await studio(people)
    browser = await switch_on(s.maker, "slow")
    push.down = True
    await assign(s, "Patience")
    await run_jobs(app)
    assert len(push.calls) == 1 and await devices(app) == 1
    push.down, push.status = False, 503
    for _ in range(6):
        await due_now(app)
        await run_jobs(app)
    assert len(push.calls) == 4  # the first and three more
    # It is no failed job: nobody has to look at it, the notice is in the app.
    assert await scalar(app, "SELECT count(*) FROM jobs_queue WHERE failed_at IS NOT NULL") == 0
    assert await scalar(app, "SELECT count(*) FROM jobs_queue WHERE done_at IS NULL") == 0

    push.status = 403  # a refusal will not change by asking again
    await assign(s, "Refused")
    await run_jobs(app)
    await due_now(app)
    await run_jobs(app)
    assert len(push.calls) == 5 and await devices(app) == 1
    push.status = 201
    await assign(s, "Back")
    await run_jobs(app)
    assert push.titles(browser)[-1] == "You were assigned to Back"


async def test_addresses_that_lead_inside_are_never_called(people, app, push):
    s = await studio(people)
    good = Browser(ec.generate_private_key(ec.SECP256R1()), os.urandom(16))
    for bad in (
        "http://push.example.net/x", "https://127.0.0.1/x", "https://localhost/x",
        "https://10.0.0.8/x", "https://169.254.169.254/latest", "https://[::1]/x",
        "https://db.internal/x", "https://push.example.net:5432/x", "https://a:b@push.example.net/",
        "https://push.example.net/ä", "https://push.example.net/\n", "file:///etc/passwd", "", "x",
    ):  # fmt: skip
        r = await s.maker.post("/push/browsers", json=good.subscription(bad))
        assert r.status_code == 422, bad
    for keys in ({"p256dh": "AAAA", "auth": "AAAA"}, {"p256dh": good.p256dh, "auth": "AAAA"}):
        r = await s.maker.post("/push/browsers", json={"endpoint": f"{HOST}/x", "keys": keys})
        assert r.status_code == 422 and r.json()["error"]["code"] == "bad_subscription"
    r = await s.maker.post("/push/browsers", json=good.subscription(f"{HOST}/{'x' * 2000}"))
    assert r.status_code == 422
    assert await devices(app) == 0

    # A public name that leads to a private address, now or later.
    await switch_on(s.maker, "turns")
    for push.address in ("127.0.0.1", "10.1.2.3", "::ffff:192.168.0.1", "169.254.169.254"):
        await assign(s, "Inside")
        await run_jobs(app)
    assert push.calls == []


async def test_one_person_has_a_limited_number_of_browsers(people, app, push):
    eve, bob = await people.make("eve"), await people.make("bob")
    await switch_on(bob, "bob")
    for n in range(MAX_BROWSERS + 3):
        await switch_on(eve, f"b{n:02}")
    async with app.state.engine.begin() as conn:
        rows = await conn.execute(text("SELECT endpoint FROM push_devices ORDER BY 1"))
        names = [r[0].rpartition("/")[2] for r in rows]
    assert names == [f"b{n:02}" for n in range(3, MAX_BROWSERS + 3)] + ["bob"]


async def test_only_signed_in_people_from_our_own_page(people, app, push):
    row = Browser(ec.generate_private_key(ec.SECP256R1()), os.urandom(16)).subscription(f"{HOST}/x")
    for path in ("/push/browsers", "/push/browsers/remove"):
        assert (await people.client().post(path, json=row)).status_code == 401
        eve = await people.make(f"eve{uuid.uuid4().hex[:6]}")
        assert (await eve.client.post(path, json=row)).status_code == 403  # without our header


async def test_a_slow_push_service_holds_up_no_other_kind_of_work():
    assert "push.send" in queue.OUTBOUND
    assert "push.notices" not in queue.OUTBOUND

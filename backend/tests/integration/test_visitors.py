"""Visitors of published sites: forms, visit counts and published status (ADR-0035)."""

# ruff: noqa: F811 (fixtures imported from the publishing tests)
import asyncio
import csv
import io
import json
import re
import time
import uuid
from datetime import UTC, datetime, timedelta
from html import escape
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import text

from app import publishing
from app.core import outbound
from app.core.config import Settings
from app.db.session import session_scope
from app.services import document_validation, site_forms, visitor_service
from tests.integration.biz import join, make_org, make_project, make_workspace, ok, run_jobs
from tests.integration.test_publishing import (  # noqa: F401  (fixtures)
    SITE,
    owner,
    page,
    personal,
    public,
    publish_settings,
    reachable,
    send,
    site,
)

KEY = "n_formkey1"
BROWSER = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130 Safari/537"}


@pytest.fixture
def db_settings(db_settings) -> Settings:
    # One test turns the limits on; the others send more than a visitor would in a minute.
    return db_settings.model_copy(update={"publish_url": SITE, "rate_limit_enabled": False})


def definition(**over) -> dict:
    return {
        "id": KEY,
        "fields": [
            {"id": "fname", "label": "Name", "kind": "text", "required": True},
            {"id": "femail", "label": "Email", "kind": "email", "required": True},
            {"id": "fmessage", "label": "Message", "kind": "long"},
            {"id": "fnews", "label": "News", "kind": "check"},
        ],
        "button": "Send",
        "thanks": "Thank you <b>",
        **over,
    }


def block(form: dict | str, inside: str = "") -> str:
    raw = form if isinstance(form, str) else json.dumps(form)
    return f'<div class="r-x rfm" data-form="{escape(raw)}">{inside}</div>'


def form_site(form: dict | str | None = None, extra: dict | None = None) -> bytes:
    inside = '<div><input type="password" name="pw"><script>evil()</script></div>'
    body = f"{block(form or definition(), inside)}<p>After the form</p>"
    return site({"index.html": page(body), "about.html": page("<p>About</p>"), **(extra or {})})


async def published(owner, name: str = "contact", **form) -> str:
    project = await personal(owner)
    await send(owner, project, form_site(definition(**form) if form else None), name=name)
    return project


def stamped(app, settings, site_id: str, age: float = 10) -> str:
    return site_forms.stamp(settings, site_id, KEY, int(time.time() - age))


async def fill(public, name: str = "contact", age: float = 10, **values) -> httpx.Response:
    """What a browser does: reads the page, waits `age` seconds, sends the form."""
    html = (await public.get(f"/{name}/")).text
    stamp = re.search(r'name="_time" value="([^"]+)"', html).group(1)
    issued = int(stamp.split(".")[0])
    real = time.time
    values = {"_form": KEY, "_time": stamp, "fname": "Ada", "femail": "ada@example.org", **values}
    try:
        site_forms.time.time = lambda: issued + age
        return await public.post(f"/{name}/_send", data=values)
    finally:
        site_forms.time.time = real


async def inbox(actor, project: str) -> dict:
    return ok(await actor.get(f"/projects/{project}/publication/messages"))


# --- the page -----------------------------------------------------------------------------------


async def test_the_server_writes_the_form_and_drops_what_was_in_it(owner, public):
    await published(owner)
    r = await public.get("/contact/")
    html = r.text
    assert 'method="post" action="_send"' in html and '<form class="r-x rfm"' in html
    assert "password" not in html and "evil" not in html and "data-form" not in html
    assert html.index("</form>") < html.index("After the form")
    assert "<rune-stamp" not in html and re.search(r'name="_time" value="\d+\.[0-9a-f]{64}"', html)
    assert r.headers["content-security-policy"] == publishing.SITE_FORM_CSP
    assert "form-action 'self'" in publishing.SITE_FORM_CSP
    assert r.headers["cache-control"] == "private, no-store" and "etag" not in r.headers
    other = await public.get("/contact/about.html")
    assert "form-action 'none'" in other.headers["content-security-policy"]
    assert "etag" in other.headers


@pytest.mark.parametrize(
    "form",
    [
        "not json",
        "[]",
        json.dumps(definition(fields=[])),
        json.dumps(definition(fields=[{"id": "fa", "label": "A", "kind": "password"}])),
        json.dumps(definition(fields=[{"id": "fa", "label": "A", "kind": "file"}])),
        json.dumps(definition(fields=[{"id": "_url", "label": "A", "kind": "text"}])),
        json.dumps(definition(fields=[{"id": "fa\n", "label": "A", "kind": "text"}])),
        json.dumps(definition(action="https://evil.example")),
        json.dumps(definition(id='n_formkey1">')),
        json.dumps(definition(id="n_formkey1\n")),
    ],
)
async def test_a_form_that_is_not_one_is_refused(owner, form):
    project = await personal(owner)
    r = await send(owner, project, form_site(form), status=422)
    assert r["error"]["code"] == "unsafe_site", r


@pytest.mark.parametrize(
    "label", ["Password", "Your pass word", "Card number", "Credit-card", "CVV", "IBAN", "PIN"]
)
async def test_secrets_cannot_be_asked_for(owner, label):
    project = await personal(owner)
    form = definition(fields=[{"id": "fa", "label": label, "kind": "text"}])
    r = await send(owner, project, form_site(form), status=422)
    assert r["error"]["code"] == "secret_field"


async def test_uploaded_forms_are_still_refused(owner):
    project = await personal(owner)
    for body in (
        '<form action="_send"><input name="x"></form>',
        '<input type="text">',
        "<textarea></textarea>",
        f'<span data-form="{escape(json.dumps(definition()))}">x</span>',
        f'<div data-form="{escape(json.dumps(definition()))}">unclosed',
    ):
        await send(owner, project, site({"index.html": page(body)}), status=422)


async def test_two_forms_may_not_share_a_key(owner):
    project = await personal(owner)
    other = {"about.html": page(block(definition(button="Other")))}
    await send(owner, project, form_site(extra=other), status=422)
    await send(owner, project, form_site(extra={"about.html": page(block(definition()))}))


# --- sending -------------------------------------------------------------------------------------


async def test_a_message_arrives_as_text_and_nothing_about_the_sender(owner, public, app):
    project = await published(owner)
    hostile = '<script>alert(1)</script>\r\n"quoted" \x00\x07end'
    r = await fill(public, fname=" Ada\nLovelace ", fmessage=hostile, fnews="on", extra="no")
    assert r.status_code == 303 and r.headers["location"] == f"/contact/_sent?form={KEY}"
    assert "set-cookie" not in r.headers
    thanks = await public.get(r.headers["location"])
    assert "Thank you &lt;b&gt;" in thanks.text and "<b>" not in thanks.text

    box = await inbox(owner, project)
    assert box["total"] == 1 and box["keep_days"] == 90
    message = box["messages"][0]
    assert message["page"] == "index.html"
    assert [(a["label"], a["value"]) for a in message["answers"]] == [
        ("Name", "Ada Lovelace"),
        ("Email", "ada@example.org"),
        ("Message", '<script>alert(1)</script>\n"quoted" end'),
        ("News", "yes"),
    ]
    async for session in session_scope(app.state.session_factory):
        row = (await session.execute(text("SELECT * FROM form_messages"))).mappings().one()
        assert set(row) == {"id", "org_id", "publication_id", "page", "answers", "created_at"}
        assert "127.0.0.1" not in str(dict(row))


async def test_what_is_not_accepted(owner, public, app, db_settings):
    project = await published(owner)
    for values, words in (
        ({"fname": ""}, "Name: needed"),
        ({"femail": "not-an-address"}, "not an email address"),
        ({"femail": "a@b.co <x>"}, "not an email address"),
        ({"fname": "a" * 201}, "Name: too long"),
        ({"fmessage": "a" * 5001}, "Message: too long"),
    ):
        r = await fill(public, **values)
        assert r.status_code == 422 and words in r.text, values
        assert r.headers["content-security-policy"] == publishing.FORM_CSP
    # What was typed comes back, as text.
    r = await fill(public, fname='"><script>x</script>', femail="no")
    assert "<script>" not in r.text and "&quot;&gt;&lt;script&gt;" in r.text

    assert (await fill(public, age=1)).status_code == 422  # too quickly
    assert (await fill(public, age=8 * 24 * 3600)).status_code == 422  # too old
    for forged in ("", "1.abc", "9999999999." + "0" * 64, "\u0661.x"):
        r = await public.post(
            "/contact/_send",
            data={"_form": KEY, "_time": forged, "fname": "A", "femail": "a@b.co"},
        )
        assert r.status_code == 422, forged
    # A field people do not see: answered as if all were well, and thrown away.
    assert (await fill(public, _url="http://spam.example")).status_code == 303

    unknown = await public.post("/contact/_send", data={"_form": "n_nothing99", "fname": "x"})
    assert unknown.status_code == 404
    many = await public.post("/contact/_send", data={f"f{i}": "x" for i in range(60)})
    assert many.status_code == 404
    huge = await public.post("/contact/_send", data={"_form": KEY, "fmessage": "a" * 200_000})
    assert huge.status_code == 413
    elsewhere = await public.post("/contact/_send", data={}, headers={"Host": "test"})
    assert elsewhere.status_code == 404
    assert (await inbox(owner, project))["total"] == 0


async def test_a_stamp_of_another_site_is_no_stamp(owner, public, db_settings):
    project = await published(owner)
    await published(owner, "second")
    html = (await public.get("/second/")).text
    stamp = re.search(r'name="_time" value="([^"]+)"', html).group(1)
    await public.get("/contact/")
    r = await public.post(
        "/contact/_send",
        data={"_form": KEY, "_time": stamp, "fname": "A", "femail": "a@b.co"},
    )
    assert r.status_code == 422 and "send it again" in r.text
    assert (await inbox(owner, project))["total"] == 0


async def test_an_unpublished_or_locked_site_takes_no_messages(owner, public):
    project = await published(owner)
    stamp = re.search(r'value="(\d+\.[0-9a-f]{64})"', (await public.get("/contact/")).text).group(1)
    data = {"_form": KEY, "_time": stamp, "fname": "A", "femail": "a@b.co"}
    ok(await owner.patch(f"/projects/{project}/publication", json={"password": "open sesame"}))
    assert (await public.post("/contact/_send", data=data)).status_code == 401
    assert (await public.get(f"/contact/_sent?form={KEY}")).status_code == 401
    ok(await owner.delete(f"/projects/{project}/publication"))
    assert (await public.post("/contact/_send", data=data)).status_code == 404
    assert (await inbox(owner, project))["total"] == 0


async def test_sending_is_limited(owner, app, publish_settings):
    await published(owner)
    strict = publishing.create_app(publish_settings.model_copy(update={"rate_limit_enabled": True}))
    transport = httpx.ASGITransport(app=strict)
    async with httpx.AsyncClient(transport=transport, base_url=SITE) as visitor:
        codes = [
            (await visitor.post("/contact/_send", data={"_form": KEY})).status_code
            for _ in range(7)
        ]
    await strict.state.engine.dispose()
    await strict.state.rate_engine.dispose()
    assert codes == [422] * 5 + [429] * 2
    async for session in session_scope(app.state.session_factory):
        keys = (await session.execute(text("SELECT key FROM rate_windows"))).scalars().all()
        assert not [k for k in keys if "127.0.0.1" in k and k.startswith("pubform")]


async def test_a_full_box_takes_no_more_and_the_owner_is_told(owner, public, app, monkeypatch):
    project = await published(owner)
    monkeypatch.setattr(visitor_service, "MAX_KEPT", 2)
    assert (await fill(public)).status_code == 303
    assert (await inbox(owner, project))["full"] is False
    assert (await fill(public)).status_code == 303
    for _ in range(2):
        assert (await fill(public)).status_code == 503
    box = await inbox(owner, project)
    assert (box["total"], box["full"]) == (2, True)
    await run_jobs(app)
    told = ok(await owner.get("/notifications"))["items"]
    assert [n["title"] for n in told if n["kind"] == "form_message"] == [
        "Message box full: Mine",
        "New message: Mine",
    ]


async def test_a_slow_body_holds_no_connection_and_is_given_up(owner, public, monkeypatch):
    await published(owner)
    monkeypatch.setattr(publishing, "BODY_SECONDS", 0.3)
    engine = public._transport.app.state.engine
    for path in ("/contact/_send", "/contact/_unlock", "/_report"):
        waiting = asyncio.Event()

        async def slow(waiting=waiting):
            yield b"_form="
            waiting.set()
            await asyncio.sleep(3)

        sent = asyncio.create_task(public.post(path, content=slow()))
        await waiting.wait()
        held = engine.pool.checkedout()
        r = await sent
        assert (held, r.status_code) == (0, 408), path
        assert r.headers["connection"] == "close"


def send_in_parts(public, stamp: str, meanwhile=None):
    """A message whose second half arrives after `meanwhile` has happened."""

    async def body():
        yield f"_form={KEY}&_time={stamp}&fname=Ada".encode()
        if meanwhile:
            await meanwhile()
        yield b"&femail=ada%40example.org"

    return public.post("/contact/_send", content=body())


async def stamp_of(public) -> str:
    html = (await public.get("/contact/")).text
    return re.search(r'name="_time" value="([^"]+)"', html).group(1)


async def test_what_happens_to_the_site_while_a_message_is_on_its_way(
    owner, public, publish_settings, monkeypatch
):
    monkeypatch.setattr(publish_settings, "publish_form_min_seconds", 0)
    project = await published(owner)
    address = f"/projects/{project}/publication"

    async def lock():
        ok(await owner.patch(address, json={"password": "open sesame"}))

    async def take_off():
        ok(await owner.delete(address))

    async def change():
        await send(owner, project, site())  # a version without the form

    async def remove():
        assert (await owner.delete(f"/projects/{project}")).status_code == 204

    assert (await send_in_parts(public, await stamp_of(public))).status_code == 303
    for meanwhile, code in ((change, 404), (take_off, 404), (lock, 401)):
        await send(owner, project, form_site())
        r = await send_in_parts(public, await stamp_of(public), meanwhile)
        assert r.status_code == code, meanwhile
    assert (await inbox(owner, project))["total"] == 1
    ok(await owner.patch(address, json={"password": ""}))
    r = await send_in_parts(public, await stamp_of(public), remove)
    assert r.status_code == 404


async def test_messages_that_arrive_together_do_not_overfill_the_box(
    owner, public, app, publish_settings, monkeypatch
):
    monkeypatch.setattr(publish_settings, "publish_form_min_seconds", 0)
    monkeypatch.setattr(visitor_service, "MAX_KEPT", 2)
    project = await published(owner)
    stamp = await stamp_of(public)
    count = visitor_service.visitor_repo.message_count

    async def counted(*args):
        kept = await count(*args)
        await asyncio.sleep(0.2)  # all have counted before one is stored
        return kept

    monkeypatch.setattr(visitor_service.visitor_repo, "message_count", counted)
    replies = await asyncio.gather(*(send_in_parts(public, stamp) for _ in range(4)))
    assert sorted(r.status_code for r in replies) == [303, 303, 503, 503]
    assert (await inbox(owner, project))["total"] == 2
    await run_jobs(app)
    told = ok(await owner.get("/notifications"))["items"]
    assert sorted(n["title"] for n in told if n["kind"] == "form_message") == [
        "Message box full: Mine",
        "New message: Mine",
    ]


async def test_a_site_does_not_change_hands_while_a_message_is_kept(owner, app):
    """Else the message would belong to whoever had the site before."""
    project = uuid.UUID(await published(owner))
    sites, factory = visitor_service.publication_repo, app.state.session_factory
    async with factory() as keeping, keeping.begin():
        await sites.hold(keeping, (await sites.of_project(keeping, project)).id)
        async with factory() as moving:
            with pytest.raises(TimeoutError):
                await asyncio.wait_for(sites.of_project(moving, project, for_update=True), 0.5)
    async with factory() as moving:
        assert await asyncio.wait_for(sites.of_project(moving, project, for_update=True), 5)


@pytest.mark.parametrize("login", ["rune_publish", "rune_app"])
async def test_a_message_to_an_organisation_is_stored_as_that_organisation(
    people, app, publish_settings, db_settings, monkeypatch, login
):
    """Row security holds for the whole request, also after the body was waited for. A server
    without a role of its own, as before 0.5.0-beta.3, still steps down to rune_app."""
    settings = publish_settings if login == "rune_publish" else db_settings
    monkeypatch.setattr(settings, "publish_form_min_seconds", 0)
    served = publishing.create_app(settings)
    boss = await people.make("boss")
    org = await make_org(boss, "acme")
    project = await make_project(boss, org, await make_workspace(boss, org, "Site"), "Shop")
    await send(boss, project["id"], form_site(), name="contact")
    roles: list[tuple] = []
    receive = visitor_service.receive

    async def seen(session, *args):
        who = text("SELECT current_user, current_setting('app.org_id', true)")
        roles.append(tuple((await session.execute(who)).one()))
        return await receive(session, *args)

    monkeypatch.setattr(visitor_service, "receive", seen)
    transport = httpx.ASGITransport(app=served)
    async with httpx.AsyncClient(transport=transport, base_url=SITE) as public:
        assert (await send_in_parts(public, await stamp_of(public))).status_code == 303
    await served.state.engine.dispose()
    await served.state.rate_engine.dispose()
    assert roles == [(login, org)]
    assert (await inbox(boss, project["id"]))["total"] == 1


# --- reading, exporting, deleting ----------------------------------------------------------------


async def test_export_delete_and_retention(owner, public, app):
    project = await published(owner)
    base = f"/projects/{project}/publication"
    await fill(public, fname="=HYPERLINK(1)", fmessage='@SUM(1)\nsecond, "line"')
    await fill(public, fname="+44 1", fmessage="-2")
    r = await owner.get(f"{base}/messages.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    rows = list(csv.reader(io.StringIO(r.text.removeprefix("\ufeff"))))
    assert rows[0] == ["Received", "Page", "Name", "Email", "Message", "News"]
    assert [row[2] for row in rows[1:]] == ["'+44 1", "'=HYPERLINK(1)"]
    assert rows[2][4] == '\'@SUM(1)\nsecond, "line"' and rows[1][4] == "'-2"

    first = (await inbox(owner, project))["messages"][0]["id"]
    assert (await owner.delete(f"{base}/messages/{first}")).status_code == 204
    assert (await owner.delete(f"{base}/messages/{first}")).status_code == 404
    assert (await inbox(owner, project))["total"] == 1

    ok(await owner.patch(base, json={"message_days": 30}))
    ok(await owner.patch(base, json={"message_days": 5000}), 422)
    async for session in session_scope(app.state.session_factory):
        await visitor_service.purge(session, datetime.now(UTC) + timedelta(days=29))
    assert (await inbox(owner, project))["total"] == 1
    async for session in session_scope(app.state.session_factory):
        await visitor_service.purge(session, datetime.now(UTC) + timedelta(days=31))
    assert (await inbox(owner, project))["total"] == 0

    await fill(public)
    assert (await owner.delete(f"{base}/messages")).status_code == 204
    assert (await inbox(owner, project))["total"] == 0


async def test_who_reads_messages(owner, public, people, app):
    boss = await people.make("boss")
    org = await make_org(boss)
    workspace = await make_workspace(boss, org, "Studio")
    project = (await make_project(boss, org, workspace))["id"]
    await send(boss, project, form_site(), name="team-form")
    await fill(public, "team-form")
    base = f"/projects/{project}/publication"

    creator = await join(boss, org, await people.make("cre"), "creator", [workspace], "edit")
    assert (await inbox(creator, project))["total"] == 1
    await run_jobs(app)
    told = ok(await boss.get("/notifications"))["items"]
    assert [n["title"] for n in told if n["kind"] == "form_message"] == ["New message: Site"]
    guest = await join(boss, org, await people.make("gus"), "guest", [workspace], "edit")
    viewer = await join(boss, org, await people.make("vic"), "viewer", [workspace], "view")
    stranger = await people.make("sam")
    message = (await inbox(boss, project))["messages"][0]["id"]
    for actor in (guest, viewer, stranger, owner):
        for method, url in (
            ("get", f"{base}/messages"),
            ("get", f"{base}/messages.csv"),
            ("delete", f"{base}/messages"),
            ("delete", f"{base}/messages/{message}"),
            ("post", f"{base}/check"),
        ):
            r = await getattr(actor, method)(url)
            assert r.status_code in (403, 404), (actor.email, method, url, r.text)
    assert ok(await guest.get(f"{base}/visits"))["counting"] is False
    assert (await stranger.get(f"{base}/visits")).status_code == 404
    assert (await inbox(boss, project))["total"] == 1
    # A message of one project cannot be deleted through another.
    mine = await published(boss, "own-form")
    r = await boss.delete(f"/projects/{mine}/publication/messages/{message}")
    assert r.status_code == 404 and (await inbox(boss, project))["total"] == 1


async def test_one_notification_without_the_visitors_words(owner, public, app):
    await published(owner)
    await fill(public, fmessage="SECRET WORDS")
    await fill(public, fmessage="more")
    await run_jobs(app)
    found = ok(await owner.get("/notifications"))
    mine = [n for n in found["items"] if n["kind"] == "form_message"]
    assert len(mine) == 1 and mine[0]["title"] == "New message: Mine"
    assert "SECRET" not in json.dumps(found) and "Ada" not in json.dumps(mine)


async def test_a_steady_stream_of_messages_is_still_told(owner, public, app, monkeypatch):
    await published(owner)
    start = datetime(2026, 1, 1, tzinfo=UTC)
    newest = text(
        "UPDATE form_messages SET created_at = :at "
        "WHERE id = (SELECT id FROM form_messages ORDER BY created_at DESC LIMIT 1)"
    )
    for i in range(10):
        moment = start + timedelta(minutes=9 * i)
        clock = SimpleNamespace(now=lambda _, moment=moment: moment)
        monkeypatch.setattr(visitor_service, "datetime", clock)
        assert (await fill(public)).status_code == 303
        async for session in session_scope(app.state.session_factory):
            await session.execute(newest, {"at": moment})
    await run_jobs(app)
    found = ok(await owner.get("/notifications"))["items"]
    assert len([n for n in found if n["kind"] == "form_message"]) == 9


# --- visit counts --------------------------------------------------------------------------------


async def test_counting_is_off_until_switched_on_and_leaves_robots_out(owner, public, app):
    project = await published(owner)
    base = f"/projects/{project}/publication"
    await public.get("/contact/", headers=BROWSER)
    assert ok(await owner.get(f"{base}/visits")) == {"counting": False, "rows": []}

    ok(await owner.patch(base, json={"count_visits": True}))
    first = await public.get("/contact/", headers=BROWSER)
    assert "set-cookie" not in first.headers
    about = await public.get("/contact/about.html", headers=BROWSER)
    again = await public.get(
        "/contact/about.html", headers={**BROWSER, "If-None-Match": about.headers["etag"]}
    )
    assert again.status_code == 304
    for agent in (
        "",
        "Googlebot/2.1 (+http://www.google.com/bot.html)",
        "curl/8.0",
        "Mozilla/5.0 HeadlessChrome/130",
        "python-httpx/0.27",
    ):
        await public.get("/contact/", headers={"User-Agent": agent})
    await public.get("/contact/", headers={**BROWSER, "Sec-Purpose": "prefetch;prerender"})
    await public.head("/contact/", headers=BROWSER)
    await public.get("/contact/styles.css", headers=BROWSER)
    await public.get("/contact/missing.html", headers=BROWSER)

    found = ok(await owner.get(f"{base}/visits"))
    assert found["counting"] is True
    assert [(r["page"], r["views"]) for r in found["rows"]] == [
        ("about.html", 2),
        ("index.html", 1),
    ]
    async for session in session_scope(app.state.session_factory):
        row = (await session.execute(text("SELECT * FROM visit_counts LIMIT 1"))).mappings().one()
        assert set(row) == {
            "id", "org_id", "publication_id", "day", "page", "views", "created_at",
        }  # fmt: skip
        await visitor_service.purge(session, datetime.now(UTC) + timedelta(days=402))
    assert ok(await owner.get(f"{base}/visits"))["rows"] == []


# --- published status ----------------------------------------------------------------------------


async def test_status_finds_broken_links_and_calls_only_public_https(
    owner, public, monkeypatch, app
):
    asked: list[str] = []
    held: list[int] = []

    async def resolve(host, port):
        return ["10.0.0.7"] if host == "inside.example" else ["93.184.216.34"]

    def fake(request: httpx.Request) -> httpx.Response:
        asked.append(f"{request.method} {request.headers['host']}{request.url.path}")
        held.append(app.state.engine.pool.checkedout())
        if request.url.path == "/gone":
            return httpx.Response(404)
        if request.url.path == "/private":
            return httpx.Response(403)
        if request.url.path == "/moved":
            return httpx.Response(301, headers={"Location": "https://10.0.0.1/"})
        return httpx.Response(200)

    monkeypatch.setattr(outbound, "resolve", resolve)
    monkeypatch.setattr(outbound, "transport", httpx.MockTransport(fake))
    body = "".join(
        f'<a href="{href}">x</a>'
        for href in (
            "about.html",
            "about.html#here",
            "about.html#nowhere",
            "nothing.html",
            "#top",
            "#missing",
            "mailto:a@b.co",
            "http://plain.example/",
            "https://ok.example/",
            "https://ok.example/gone",
            "https://ok.example/private",
            "https://ok.example/moved",
            "https://inside.example/",
            "https://127.0.0.1/",
        )
    )
    project = await personal(owner)
    files = {"index.html": page(body), "about.html": page('<h2 id="here">x</h2>')}
    await send(owner, project, site(files), name="linked")
    found = ok(await owner.post(f"/projects/{project}/publication/check"))
    assert found["up"] is True
    assert {(p["link"], p["problem"]) for p in found["problems"]} == {
        ("about.html#nowhere", "missing"),
        ("nothing.html", "missing"),
        ("#missing", "missing"),
        ("https://ok.example/gone", "error"),
        ("https://inside.example/", "no_answer"),
        ("https://127.0.0.1/", "no_answer"),
    }
    assert found["not_checked"] == 2  # http, and the refusal
    assert not any(held)  # no database connection waits for another site
    # Nothing was sent to an address inside, and no redirect was followed.
    assert sorted(asked) == [
        "HEAD ok.example/",
        "HEAD ok.example/gone",
        "HEAD ok.example/moved",
        "HEAD ok.example/private",
    ]

    app.state.settings.rate_limit_enabled = True
    codes = [
        (await owner.post(f"/projects/{project}/publication/check")).status_code for _ in range(5)
    ]
    assert codes.count(429) >= 2


async def test_a_moved_project_takes_its_messages_and_keeps_them_private(owner, public, people):
    project = await published(owner)
    await fill(public)
    org = await make_org(owner)
    workspace = await make_workspace(owner, org, "Studio")
    ok(await owner.post(f"/projects/{project}/move", json={"workspace_id": workspace}))
    assert (await inbox(owner, project))["total"] == 1


async def test_the_cloud_takes_a_document_with_a_form(owner):
    """The server's copy of the document contract must know the form, or upload fails."""
    server = Path(document_validation.__file__).parents[1] / "contracts" / "document.schema.json"
    shared = Path(__file__).parents[3] / "packages" / "document" / "schemas" / server.name
    assert json.loads(server.read_text("utf-8")) == json.loads(shared.read_text("utf-8"))
    doc = document_validation.default_document("Forms")
    root = next(iter(doc["pages"].values()))["rootId"]
    base = {"style": {"base": {}}}
    doc["nodes"][root]["children"] = ["n_section01"]
    doc["nodes"]["n_section01"] = {
        "id": "n_section01", "type": "section", "parentId": root, "children": ["n_formkey1"],
        "props": {}, **base,
    }  # fmt: skip
    fields = [{"id": "fname", "label": "Name", "kind": "text"}]
    frame = {
        "id": "n_formkey1", "type": "frame", "parentId": "n_section01", "children": [],
        "props": {"form": {"fields": fields, "button": "Send", "thanks": "Thanks"}}, **base,
    }  # fmt: skip
    doc["nodes"]["n_formkey1"] = frame
    assert document_validation.validate_document(doc) == []
    fields[0]["kind"] = "password"
    assert document_validation.validate_document(doc) != []

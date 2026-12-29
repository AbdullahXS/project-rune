"""The relay for Find: signed-in people, listed hosts, capped, and silent about what was asked."""

import logging

import httpx
import pytest

from app.core import outbound
from app.services import relay

pytestmark = pytest.mark.integration

PUBLIC = "93.184.216.34"
API = "https://images-api.nasa.gov/search?q=secretlaunch"
FILE = "https://images-assets.nasa.gov/image/a.jpg"


@pytest.fixture
def web(monkeypatch):
    replies: dict[str, httpx.Response] = {}
    asked: list[httpx.Request] = []
    names: dict[str, list[str]] = {}

    async def resolve(host: str, port: int) -> list[str]:
        return names.get(host, [PUBLIC])

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        return replies.get(request.url.path, httpx.Response(404))

    monkeypatch.setattr(outbound, "resolve", resolve)
    monkeypatch.setattr(outbound, "transport", httpx.MockTransport(answer))
    return names, replies, asked


async def ask(who, url=API, source="nasa", kind="json"):
    return await who.post("/relay", json={"source": source, "url": url, "kind": kind})


async def test_only_for_signed_in_people(client, web):
    body = {"source": "nasa", "url": API, "kind": "json"}
    r = await client.post("/relay", json=body, headers={"X-Rune-CSRF": "1"})
    assert r.status_code == 401
    assert (await client.get("/relay")).status_code == 401
    assert web[2] == []


async def test_answers_and_files_come_through_and_leave_no_trace(people, web, capfd, caplog):
    _, replies, asked = web
    caplog.set_level(logging.DEBUG)
    who = await people.make("a")
    assert "nasa" in (await who.get("/relay")).json()["sources"]
    replies["/search"] = httpx.Response(200, json={"found": 1})
    r = await ask(who)
    assert r.status_code == 200 and r.json() == {"found": 1}
    assert r.headers["cache-control"] == "no-store"
    replies["/image/a.jpg"] = httpx.Response(200, content=b"<html>hi</html>")
    r = await ask(who, FILE, kind="file")
    assert r.content == b"<html>hi</html>"
    # Never something a browser would show as a page of ours.
    assert r.headers["content-type"] == "application/octet-stream"
    assert "attachment" in r.headers["content-disposition"]
    # The source learns the name of the program and nothing about the person.
    for request in asked:
        assert request.headers["user-agent"] == relay.AGENT
        assert "cookie" not in request.headers and "referer" not in request.headers
    written = "".join(capfd.readouterr()) + caplog.text
    assert "secretlaunch" not in written and "nasa.gov" not in written


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/search",
        "http://images-api.nasa.gov/search",
        "https://images-api.nasa.gov:8443/search",
        "https://images-api.nasa.gov.example.com/search",
        "https://images-api.nasa.gov@example.com/search",
        "https://api.polyhaven.com/assets",  # on the list of another source
        "https://127.0.0.1/search",
    ],
)
async def test_other_addresses_are_refused(people, web, url):
    who = await people.make("a")
    r = await ask(who, url)
    assert r.status_code == 422 and r.json()["error"]["code"] == "not_on_list", r.text
    assert web[2] == []


async def test_a_redirect_stays_on_the_list(people, web):
    names, replies, asked = web
    who = await people.make("a")
    zipped = "https://ambientcg.com/get?file=a.zip"
    store = "https://acg-download.struffelproductions.com/file/a.zip"
    replies["/get"] = httpx.Response(302, headers={"location": store})
    replies["/file/a.zip"] = httpx.Response(200, content=b"PK")
    assert (await ask(who, zipped, "ambientcg", "file")).content == b"PK"
    replies["/get"] = httpx.Response(302, headers={"location": "https://example.com/a.zip"})
    seen = len(asked)
    r = await ask(who, zipped, "ambientcg", "file")
    assert r.status_code == 422 and len(asked) == seen + 1
    replies["/get"] = httpx.Response(302, headers={"location": "/get"})
    assert (await ask(who, zipped, "ambientcg", "file")).status_code == 502
    # A listed name that points into this network.
    names["ambientcg.com"] = ["10.0.0.5"]
    assert (await ask(who, zipped, "ambientcg", "file")).status_code == 422


async def test_failures_say_what_is_wrong(people, web, monkeypatch):
    _, replies, _ = web
    who = await people.make("a")
    assert (await ask(who)).json()["error"]["code"] == "source_missing"
    replies["/search"] = httpx.Response(429)
    assert (await ask(who)).json()["error"]["code"] == "source_busy"
    replies["/search"] = httpx.Response(200, content=b"<html>")
    assert (await ask(who)).json()["error"]["code"] == "source_failed"
    monkeypatch.setitem(relay.MAX_BYTES, "json", 4)
    replies["/search"] = httpx.Response(200, json={"found": 1})
    r = await ask(who)
    assert r.status_code == 413 and r.json()["error"]["code"] == "source_too_large"


async def test_switched_off_and_limited(people, app, web, monkeypatch):
    who = await people.make("a")
    monkeypatch.setattr(app.state.settings, "relay_sources", "cleveland")
    assert (await who.get("/relay")).json()["sources"] == ["cleveland"]
    r = await ask(who)
    assert r.status_code == 404 and r.json()["error"]["code"] == "source_off"
    monkeypatch.setattr(app.state.settings, "relay_sources", "all")
    monkeypatch.setattr(app.state.settings, "rate_limit_enabled", True)
    monkeypatch.setattr(app.state.settings, "rate_limit_relay_per_minute", 2)
    codes = [(await ask(who)).status_code for _ in range(4)]
    assert codes[-1] == 429 and web[2]

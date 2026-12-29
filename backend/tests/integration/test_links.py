"""From a link: public addresses only, the type judged by the bytes, a size cap, quiet logs."""

import httpx
import pytest

from app.core import outbound
from app.services import link_fetch

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64
PUBLIC = "93.184.216.34"


@pytest.fixture
def web(monkeypatch):
    """A made-up web: host name to addresses, path to reply."""
    names = {"pictures.example.com": [PUBLIC], "intranet.example.com": ["10.0.0.5"]}
    replies: dict[str, httpx.Response] = {}
    asked: list[str] = []

    async def resolve(host: str, port: int) -> list[str]:
        return names[host]

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(f"{request.headers['host']}{request.url.path}")
        return replies.get(request.url.path, httpx.Response(404))

    monkeypatch.setattr(outbound, "resolve", resolve)
    monkeypatch.setattr(outbound, "transport", httpx.MockTransport(answer))
    return names, replies, asked


async def signed_in(client) -> dict[str, str]:
    body = {"email": "link@example.com", "password": "correct horse battery", "display_name": "L"}
    reply = await client.post("/auth/register", json=body)
    assert reply.status_code == 201, reply.text
    return {"X-Rune-CSRF": "1"}


async def ask(client, headers, path, kind="picture", host="pictures.example.com"):
    return await client.post(
        "/links/file", json={"url": f"https://{host}{path}", "kind": kind}, headers=headers
    )


async def test_only_for_signed_in_people(client, web):
    reply = await ask(client, {}, "/a.png")
    assert reply.status_code == 401
    assert web[2] == []


async def test_a_picture_and_a_sheet_come_through(client, web, capfd):
    _, replies, _ = web
    headers = await signed_in(client)
    replies["/a.png"] = httpx.Response(200, content=PNG, headers={"content-type": "text/html"})
    replies["/moved"] = httpx.Response(302, headers={"location": "/a.png"})
    replies["/t.csv"] = httpx.Response(200, content=b"name,price\nBread,2\n")
    reply = await ask(client, headers, "/moved")
    assert reply.status_code == 200, reply.text
    assert reply.content == PNG
    assert reply.headers["content-type"] == "image/png"
    sheet = await ask(client, headers, "/t.csv", "sheet")
    assert sheet.content.startswith(b"name,price")
    assert sheet.headers["content-type"].startswith("text/csv")
    output = "".join(capfd.readouterr())
    assert "pictures.example.com" not in output


@pytest.mark.parametrize(
    ("path", "host", "code"),
    [
        ("/a.png", "intranet.example.com", "link_blocked"),
        ("/inside", "pictures.example.com", "link_blocked"),
        ("/page", "pictures.example.com", "link_type"),
        ("/gone", "pictures.example.com", "link_failed"),
        ("/loop", "pictures.example.com", "link_failed"),
    ],
)
async def test_refusals(client, web, path, host, code):
    _, replies, _ = web
    headers = await signed_in(client)
    replies["/a.png"] = httpx.Response(200, content=PNG)
    replies["/inside"] = httpx.Response(
        302, headers={"location": "https://intranet.example.com/a.png"}
    )
    replies["/page"] = httpx.Response(200, content=b"<html>sign in</html>")
    replies["/loop"] = httpx.Response(302, headers={"location": "/loop"})
    reply = await ask(client, headers, path, host=host)
    assert reply.status_code == 422, reply.text
    assert reply.json()["error"]["code"] == code


async def test_too_large_is_refused(client, web, monkeypatch):
    _, replies, _ = web
    headers = await signed_in(client)
    monkeypatch.setitem(link_fetch.MAX_BYTES, "picture", 16)
    replies["/a.png"] = httpx.Response(200, content=PNG)
    reply = await ask(client, headers, "/a.png")
    assert reply.json()["error"]["code"] == "link_too_large"


async def test_no_connection_is_held_while_the_other_side_answers(app, client, web, monkeypatch):
    _, replies, _ = web
    headers = await signed_in(client)
    replies["/a.png"] = httpx.Response(200, content=PNG)
    held: list[int] = []

    async def resolve(host: str, port: int) -> list[str]:
        held.append(app.state.engine.pool.checkedout())
        return [PUBLIC]

    monkeypatch.setattr(outbound, "resolve", resolve)
    assert (await ask(client, headers, "/a.png")).status_code == 200
    assert held == [0]

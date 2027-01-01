import json

import httpx
import pytest

from app.core import outbound
from app.core.error_reports import MOST_AT_ONCE, ErrorReports, endpoint
from app.main import create_app

DSN = "https://abc@errors.example.com/42"


@pytest.fixture
def service(monkeypatch):
    calls: list[httpx.Request] = []

    async def resolve(host, port):
        return ["93.184.216.34"]

    def answer(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(200)

    monkeypatch.setattr(outbound, "resolve", resolve)
    monkeypatch.setattr(outbound, "transport", httpx.MockTransport(answer))
    return calls


def fail() -> ValueError:
    try:
        raise ValueError("the password of ona@example.com is swordfish")
    except ValueError as exc:
        return exc


@pytest.mark.parametrize("nothing", [None, ""])
async def test_nothing_leaves_unless_an_address_is_set(service, nothing):
    reports = ErrorReports(nothing)
    reports.tell(fail(), "GET /projects/{project_id}")
    await reports.finished()
    assert service == []


async def test_it_says_where_and_never_what(service):
    reports = ErrorReports(DSN)
    for _ in range(5):  # one error that repeats is told once a minute
        reports.tell(fail(), "GET /projects/{project_id}")
    await reports.finished()
    [sent] = service
    assert sent.url.path == "/api/42/envelope/" and sent.headers["host"] == "errors.example.com"
    assert "sentry_key=abc" in sent.headers["x-sentry-auth"]
    head, item, event = map(json.loads, sent.content.decode().split("\n"))
    assert item == {"type": "event"} and head["event_id"] == event["event_id"]
    # Exactly these fields: whoever adds one has to think about what it can hold.
    assert event.keys() == {
        "event_id", "timestamp", "platform", "level", "transaction", "exception",
    }  # fmt: skip
    [value] = event["exception"]["values"]
    assert value.keys() == {"type", "stacktrace"} and value["type"] == "builtins.ValueError"
    [frame] = value["stacktrace"]["frames"]
    assert frame.keys() == {"filename", "function", "lineno"}
    assert frame["filename"] == "tests/unit/test_error_reports.py"


async def test_a_flood_of_errors_is_cut_off(service):
    reports = ErrorReports(DSN)
    for n in range(20):
        exec(f"class E{n}(Exception): pass\nreports.tell(E{n}(), 'worker')")  # noqa: S102
    await reports.finished()
    assert len(service) == 1  # without a place they are one and the same
    for n in range(20):
        code = compile("\n" * n + "raise KeyError", "somewhere/made_up.py", "exec")
        try:
            exec(code)  # noqa: S102
        except KeyError as exc:
            reports.tell(exc, "worker")
    await reports.finished()
    assert len(service) == 1 + MOST_AT_ONCE


async def test_a_service_that_is_down_is_no_second_error(monkeypatch):
    async def nowhere(host, port):
        raise OSError

    monkeypatch.setattr(outbound, "resolve", nowhere)
    reports = ErrorReports(DSN)
    reports.tell(fail(), "worker")
    await reports.finished()


@pytest.mark.parametrize("dsn", [None, DSN])
async def test_a_failing_request_tells_nothing_about_who_asked_for_what(service, settings, dsn):
    app = create_app(settings.model_copy(update={"error_report_dsn": dsn}))

    @app.get("/broken/{name}")
    async def broken(name: str, q: str):
        raise RuntimeError(f"{name} {q}")

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        r = await client.get(
            "/broken/ona@example.com?q=secret-search",
            headers={"Authorization": "Bearer secret-token", "User-Agent": "secret-agent"},
            cookies={"rune_access": "secret-cookie"},
        )
    assert r.status_code == 500
    await app.state.errors.finished()
    if dsn is None:
        assert service == []
        return
    [sent] = service
    text = sent.content.decode() + str(sent.headers) + str(sent.url)
    assert '"transaction": "GET /broken/{name}"' in text
    for private in ("ona@", "secret", "127.0.0.1", "testclient"):
        assert private not in text


@pytest.mark.parametrize(
    ("path", "pattern"),
    [
        ("/share/a-share-token", "GET /share/{token}"),
        ("/share/a-share-token/files/hero.png", "GET /share/{token}/files/{name}"),
        ("/play/a-play-ticket-long-enough", "GET /play/{ticket}"),
        # Fails before any route is known: then there is no path at all.
        ("/a-share-token", "GET unmatched"),
    ],
)
async def test_the_address_is_told_as_a_pattern_because_a_token_can_stand_in_it(
    service, settings, monkeypatch, path, pattern
):
    """No database answers here, so every one of these fails inside its own route."""
    app = create_app(settings.model_copy(update={"error_report_dsn": DSN}))
    if pattern.endswith("unmatched"):

        async def broken(*_):
            raise RuntimeError(path)

        monkeypatch.setattr(type(app.router), "__call__", broken)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        assert (await client.get(path)).status_code == 500
    await app.state.errors.finished()
    [sent] = service
    text = sent.content.decode()
    assert json.loads(text.split("\n")[2])["transaction"] == pattern
    for typed in ("a-share-token", "a-play-ticket", "hero.png"):
        assert typed not in text + str(sent.headers) + str(sent.url)


@pytest.mark.parametrize(
    "dsn",
    [
        "http://a@b.example/1",
        "https://b.example/1",
        "https://a@b.example",
        "https://a@127.0.0.1/1",
        "nonsense",
    ],
)
def test_what_is_no_address_is_refused(dsn, settings):
    with pytest.raises(ValueError):
        endpoint(dsn)
    with pytest.raises(ValueError):  # at the start, not at the first error
        create_app(settings.model_copy(update={"error_report_dsn": dsn}))

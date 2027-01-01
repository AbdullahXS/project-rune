"""A share token and a play ticket are credentials: no line of the log may hold one."""

import logging

import httpx
import pytest
from sqlalchemy.exc import OperationalError

from app.core.logging import configure_logging
from app.main import create_app
from app.services import play_service, share_service

SECRET = "Sekret" + "k" * 37


def _lost(*_args, **_kwargs):
    raise OperationalError("SELECT 1", None, Exception(f"server closed: /share/{SECRET}"))


@pytest.fixture
async def said(settings, monkeypatch, capsys, caplog):
    """What is written down while a route whose database has gone is asked for."""
    for service, name in ((share_service, "describe"), (play_service, "play")):

        async def lost(*_args, **_kwargs):
            _lost()

        monkeypatch.setattr(service, name, lost)
    app = create_app(settings.model_copy(update={"app_env": "prod"}))
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:

        async def ask(path: str) -> str:
            configure_logging("prod")  # the logger keeps the stream it is configured with
            answer = await client.get(path)
            assert SECRET not in answer.text
            said = capsys.readouterr()
            return said.out + said.err + caplog.text

        yield ask
    configure_logging("test")


@pytest.mark.parametrize("path", [f"/share/{SECRET}", f"/play/{SECRET}"])
async def test_a_database_error_does_not_write_down_the_link(said, path):
    lines = await said(path)
    assert "unhandled_exception" in lines and "OperationalError" in lines
    assert SECRET not in lines
    assert f"/{path.split('/')[1]}/[token]" in lines


async def test_an_address_typed_wrong_is_cleaned_too(said):
    for path in (f"/share//{SECRET}", f"/api//share/{SECRET}", f"/api/share/{SECRET}/pages"):
        lines = await said(path)
        assert '"event": "request"' in lines and SECRET not in lines, lines


def test_what_the_web_server_writes_itself_is_cleaned(caplog):
    """An answer that breaks off half way is reported by uvicorn, with the whole message."""
    configure_logging("test")
    log = logging.getLogger("uvicorn.error")
    try:
        _lost()
    except OperationalError as exc:
        log.error("Exception in ASGI application\n", exc_info=exc)
    log.warning('%s - "WebSocket %s" 403', "1.2.3.4", f"/share/{SECRET}/live")
    assert len(caplog.records) == 2
    text = "".join(logging.Formatter().format(r) for r in caplog.records) + caplog.text
    assert SECRET not in text and "OperationalError" in text and "/share/[token]/live" in text

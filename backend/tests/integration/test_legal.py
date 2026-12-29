"""Where to read about privacy and terms, and whom to ask: only what somebody has entered."""

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from tests.integration.biz import ok
from tests.integration.prod import make_review, studio


async def test_nothing_is_shown_until_it_is_entered(people, client, app, monkeypatch):
    empty = {"privacy": "", "terms": "", "contact": ""}
    assert ok(await client.get("/capabilities"))["legal"] == empty
    monkeypatch.setattr(app.state.settings, "privacy_url", "https://example.com/privacy")
    assert ok(await client.get("/capabilities"))["legal"] == {
        **empty,
        "privacy": "https://example.com/privacy",
    }


async def test_a_client_sees_whom_to_ask_and_nothing_else_of_the_profile(people):
    s = await studio(people)
    review = await make_review(s, external=[{"name": "Cleo", "email": "cleo@example.com"}])
    link = f"/share/{review['links'][0]['token']}"
    public = people.client()
    shared = ok(await public.get(link))
    assert (shared["contact_email"], shared["privacy_url"]) == ("", "")
    profile = {
        "contact_email": "studio@example.com",
        "privacy_url": "https://example.com/p",
        "industry": "Fishing",
    }
    ok(await s.owner.patch(s.base, json={"profile": profile}))
    r = await public.get(link)
    shared = ok(r)
    assert shared["contact_email"] == "studio@example.com"
    assert shared["privacy_url"] == "https://example.com/p" and "Fishing" not in r.text
    for bad in ("javascript:alert(1)", "http://example.com", 'https://a.example/"><b>'):
        r = await s.owner.patch(s.base, json={"profile": {**profile, "privacy_url": bad}})
        assert r.status_code == 422, bad


@pytest.mark.parametrize(
    "bad",
    [
        {"privacy_url": "javascript:alert(1)"},
        {"terms_url": "example.com/terms"},
        {"contact": 'https://a.example/"onclick'},
        {"contact": "javascript:x@example.com"},
    ],
)
def test_an_address_that_could_do_harm_stops_the_server(bad):
    with pytest.raises(ValidationError):
        Settings(app_env="prod", jwt_secret="a" * 32, _env_file=None, **bad)

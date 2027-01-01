"""Ordinary use never ends a session, and a stolen token never outlives a few seconds (ADR-0055)."""

import asyncio

import pytest
from sqlalchemy import text

from app.main import create_app
from app.services import auth_service
from tests.integration.conftest import PASSWORD, make_client, register

pytestmark = pytest.mark.integration


async def sign_in(http) -> str:
    body = {"email": "a@example.com", "password": PASSWORD, "client": "desktop"}
    r = await http.post("/auth/login", json=body)
    assert r.status_code == 200, r.text
    return r.json()["refresh_token"]


async def renew(http, token: str):
    return await http.post("/auth/refresh", json={"client": "desktop", "refresh_token": token})


async def renewed(http, token: str) -> str:
    r = await renew(http, token)
    assert r.status_code == 200, r.text
    return r.json()["refresh_token"]


async def later(app, seconds: float) -> None:
    """As if that much time had gone by since each token was replaced."""
    async with app.state.engine.begin() as conn:
        await conn.execute(
            text("UPDATE refresh_tokens SET revoked_at = revoked_at - make_interval(secs => :s)"),
            {"s": seconds},
        )


async def live(app) -> int:
    async with app.state.engine.connect() as conn:
        return await conn.scalar(
            text("SELECT count(*) FROM refresh_tokens WHERE revoked_at IS NULL")
        )


@pytest.fixture
async def token(app, client):
    await register(client, "a@example.com")
    client.cookies.clear()
    async with app.state.engine.begin() as conn:
        await conn.execute(text("DELETE FROM refresh_tokens"))
    return await sign_in(client)


async def test_two_tabs_that_renew_at_once_stay_signed_in(app, client, token):
    answers = await asyncio.gather(*(renew(client, token) for _ in range(3)))
    assert [r.status_code for r in answers] == [200, 200, 200]
    given = {r.json()["refresh_token"] for r in answers}
    assert len(given) == 1, "whichever answer arrives last, everybody holds the same token"
    assert await live(app) == 1
    await renewed(client, given.pop())


async def test_an_answer_lost_on_the_way_can_be_asked_for_again(app, client, token):
    await renew(client, token)  # the connection broke before this arrived
    again = await renewed(client, token)
    await later(app, 3600)
    await renewed(client, again)
    assert await live(app) == 1


async def test_a_token_used_again_later_ends_the_session(app, client, token):
    successor = await renewed(client, token)
    await later(app, auth_service.LATE_SECONDS + 1)
    assert (await renew(client, token)).status_code == 401
    assert (await renew(client, successor)).status_code == 401
    assert await live(app) == 0


async def test_a_token_whose_successor_was_used_ends_the_session_at_once(app, client, token):
    """Whoever went on has the successor. The one who still comes with the old one is another."""
    second = await renewed(client, token)
    third = await renewed(client, second)
    assert (await renew(client, token)).status_code == 401
    assert (await renew(client, third)).status_code == 401
    assert await live(app) == 0


async def test_signing_out_leaves_no_window(app, client, token):
    successor = await renewed(client, token)
    out = await client.post("/auth/logout", json={"client": "desktop", "refresh_token": successor})
    assert out.status_code == 204
    assert (await renew(client, token)).status_code == 401
    assert (await renew(client, successor)).status_code == 401


async def test_whoever_follows_at_each_step_is_found_out(app, client, token):
    """Somebody with a copy who always comes seconds after the owner: a few times a day at most."""
    for _ in range(auth_service.LATE_A_DAY):
        successor = await renewed(client, token)
        assert await renewed(client, token) == successor
        token = successor
    successor = await renewed(client, token)
    assert (await renew(client, token)).status_code == 401
    assert (await renew(client, successor)).status_code == 401


@pytest.fixture
async def limited(app, db_settings):
    strict = {"rate_limit_enabled": True, "rate_limit_auth_per_minute": 3}
    made = create_app(db_settings.model_copy(update=strict))
    async with make_client(made) as client:
        yield client
    await made.state.engine.dispose()


async def test_a_whole_office_behind_one_address_can_renew(client, limited, token):
    tokens = [token] + [await sign_in(client) for _ in range(5)]
    assert [(await renew(limited, t)).status_code for t in tokens] == [200] * 6


async def test_one_session_cannot_renew_without_end_and_survives_the_limit(client, limited, token):
    for _ in range(3):
        token = await renewed(limited, token)
    refused = await renew(limited, token)
    assert refused.status_code == 429 and int(refused.headers["retry-after"]) > 0
    await renewed(client, token)  # nothing was used up by the refusal


async def test_guesses_are_counted_by_address(limited, token):
    codes = [(await renew(limited, f"guess-{n}")).status_code for n in range(5)]
    assert codes == [401] * 3 + [429] * 2
    assert (await renew(limited, token)).status_code == 200

"""One account, many addresses: guessing its password gets slow, and its owner still gets in."""

import asyncio

import httpx
import pytest
from sqlalchemy import text

from app.main import create_app
from tests.integration.biz import ok, run_jobs
from tests.integration.conftest import CSRF, PASSWORD
from tests.integration.test_account import NEW_PASSWORD, mails, token_in

pytestmark = pytest.mark.integration
WRONG = "wrong-password"


async def attempt(app, address: str, email: str, password: str = WRONG) -> httpx.Response:
    transport = httpx.ASGITransport(app=app, client=(address, 4000))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.post("/auth/login", json={"email": email, "password": password})


async def from_everywhere(app, email: str, count: int, first: int = 0) -> list[httpx.Response]:
    """Wrong tries at one account, each from a network of its own."""
    return [
        await attempt(app, f"20.{n // 200}.{n % 200}.9", email) for n in range(first, first + count)
    ]


async def later(app, seconds: int) -> None:
    """Time passes."""
    async with app.state.engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE sign_in_waits SET wait_until = wait_until - make_interval(secs => :s), "
                "last_at = last_at - make_interval(secs => :s), "
                "mailed_at = mailed_at - make_interval(secs => :s)"
            ),
            {"s": seconds},
        )


def refused_for(response: httpx.Response) -> int:
    assert response.status_code == 429, response.text
    error = response.json()["error"]
    assert error["code"] == "rate_limited"
    assert response.headers["retry-after"] == str(error["details"]["retry_after"])
    return error["details"]["retry_after"]


async def test_many_addresses_do_not_make_guessing_fast(people, app):
    ann = await people.make("ann")
    answers = await from_everywhere(app, ann.email, 60)
    assert [r.status_code for r in answers[:20]] == [401] * 20
    assert sum(r.status_code == 401 for r in answers) <= 38
    assert 1 <= refused_for(answers[-1]) <= 60
    # A new try is worth waiting for, and only one of them is let through.
    await later(app, 61)
    again = await from_everywhere(app, ann.email, 5, first=100)
    assert [r.status_code for r in again] == [401, 429, 429, 429, 429]


async def test_the_owner_still_gets_in_where_they_have_been_before(people, app):
    ann = await people.make("ann")  # registered from 127.0.0.0/24
    assert (await from_everywhere(app, ann.email, 60))[-1].status_code == 429
    assert (await attempt(app, "127.0.0.44", ann.email, PASSWORD)).status_code == 200
    # Their other devices stay signed in as well.
    assert (await ann.get("/auth/me")).status_code == 200


async def test_a_reset_by_mail_opens_a_new_place(people, app):
    ann = await people.make("ann")
    await from_everywhere(app, ann.email, 60)
    assert (await attempt(app, "81.2.3.4", ann.email, PASSWORD)).status_code == 429
    transport = httpx.ASGITransport(app=app, client=("81.2.3.4", 4000))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        ok(await client.post("/auth/password/forgot", json={"email": ann.email}), 202)
        await run_jobs(app)
        [token] = [token_in(m) for m in mails(app, ann.email) if "reset-password" in m]
        body = {"token": token, "password": NEW_PASSWORD}
        assert (await client.post("/auth/password/reset", json=body)).status_code == 204
    await from_everywhere(app, ann.email, 5, first=70)
    assert (await attempt(app, "81.2.3.4", ann.email, NEW_PASSWORD)).status_code == 200


async def test_one_place_waits_longer_each_time_and_never_for_ever(people, app):
    ann = await people.make("ann")
    place = "9.9.9.9"
    assert [(await attempt(app, place, ann.email)).status_code for _ in range(5)] == [401] * 5
    waits = []
    for _ in range(8):
        waits.append(refused_for(await attempt(app, place, ann.email)))
        # Asking meanwhile makes it no longer, and even the right password tells nothing.
        assert refused_for(await attempt(app, place, ann.email, PASSWORD)) <= waits[-1]
        await later(app, waits[-1])
        assert (await attempt(app, place, ann.email)).status_code == 401
    for waited, planned in zip(waits, [30, 60, 120, 240, 300, 300, 300, 300], strict=True):
        assert planned - 10 < waited <= planned
    await later(app, 300)
    assert (await attempt(app, place, ann.email, PASSWORD)).status_code == 200
    # Getting in begins the count again.
    assert [(await attempt(app, place, ann.email)).status_code for _ in range(5)] == [401] * 5


async def test_nobody_learns_whether_there_is_an_account(people, app):
    ann = await people.make("ann")

    def told(answers):
        return [
            (r.status_code, r.json()["error"]["code"], r.json()["error"]["message"])
            for r in answers
        ]

    known = await from_everywhere(app, ann.email, 40)
    unknown = await from_everywhere(app, "nobody@example.com", 40)
    assert told(known) == told(unknown)
    # A try from one place counts the same however the address is written.
    assert (await attempt(app, "30.0.0.1", "NoBody@Example.com")).status_code == 429
    async with app.state.engine.connect() as conn:
        kept = str((await conn.execute(text("SELECT * FROM sign_in_waits"))).all())
        queued = str((await conn.execute(text("SELECT payload FROM jobs_queue"))).all())
    assert "nobody" not in (kept + queued).lower() and ann.email not in kept + queued


async def test_the_count_is_shared_by_all_processes(people, app, db_settings):
    ann = await people.make("ann")
    other = create_app(db_settings)
    try:
        for n in range(5):
            assert (await attempt((app, other)[n % 2], "9.9.9.9", ann.email)).status_code == 401
        assert (await attempt(app, "9.9.9.9", ann.email)).status_code == 429
        assert (await attempt(other, "9.9.9.9", ann.email)).status_code == 429
    finally:
        await other.state.engine.dispose()


async def test_all_at_once_is_no_way_around_it(people, app):
    ann = await people.make("ann")
    answers = await asyncio.gather(*(attempt(app, "9.9.9.9", ann.email) for _ in range(20)))
    assert sorted(r.status_code for r in answers) == [401] * 5 + [429] * 15


async def test_the_owner_is_told_once_and_nobody_can_be_flooded(people, app):
    ann, bob = await people.make("ann"), await people.make("bob")
    await run_jobs(app)
    token = token_in(mails(app, ann.email)[0])
    assert (
        await ann.client.post("/auth/email/verify", json={"token": token}, headers=CSRF)
    ).status_code == 204

    async def warned(address: str) -> int:
        await run_jobs(app)
        return sum("tried to sign in" in m for m in mails(app, address))

    for address in (ann.email, bob.email, "nobody@example.com"):
        await from_everywhere(app, address, 40)
    assert await warned(ann.email) == 1
    assert await warned(bob.email) == 0  # never confirmed: it may be somebody else's address
    assert await warned("nobody@example.com") == 0
    for day in range(3):
        await later(app, 86_400)
        await from_everywhere(app, ann.email, 40, first=200 * (day + 1))
    assert await warned(ann.email) == 1
    await later(app, 5 * 86_400)
    await from_everywhere(app, ann.email, 40, first=1000)
    assert await warned(ann.email) == 2


async def test_it_can_be_switched_off_with_the_other_limits(people, app, db_settings):
    ann = await people.make("ann")
    free = create_app(db_settings.model_copy(update={"rate_limit_enabled": False}))
    try:
        for _ in range(8):
            assert (await attempt(free, "9.9.9.9", ann.email)).status_code == 401
    finally:
        await free.state.engine.dispose()

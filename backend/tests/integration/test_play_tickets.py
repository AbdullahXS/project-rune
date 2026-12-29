"""Play tickets: an address for the player that is good for one film, one round, a short time."""

from datetime import timedelta

import pytest
from sqlalchemy import text

from app.core import security
from app.core.logging import configure_logging
from app.services import periodic, play_service, upload_service
from tests.integration.biz import ok
from tests.integration.prod import studio
from tests.integration.test_film_review import (
    CLEO,
    MP4,
    add_film,
    film_review,
    ticket_for,
    watched,
    with_film,
)

pytestmark = pytest.mark.integration

LONG = MP4 + bytes(range(256)) * 40  # some parts long, once a part is 1000 bytes


@pytest.fixture(autouse=True)
def small_parts(monkeypatch):
    monkeypatch.setattr(upload_service, "PART_BYTES", 4000)
    monkeypatch.setattr(play_service, "PART_BYTES", 1000)


async def setting(people, data: bytes = LONG):
    """A studio, its review with a film, the client's address of that film and the client."""
    s = await studio(people)
    await with_film(s)
    review = await film_review(s, data)
    public = people.client()
    link = f"/share/{review['links'][0]['token']}"
    [film] = ok(await public.get(link))["review"]["films"]
    return s, review, f"{link}/films/{film['id']}", public


async def part(who, ticket: str, first: int = 0):
    return await who.get(f"/play/{ticket}", headers={"Range": f"bytes={first}-"})


async def test_a_long_film_comes_in_parts_from_any_place(people):
    _, _, address, public = await setting(people)
    ticket = ok(await ticket_for(public, address))["ticket"]
    # "Everything from here" gets one part, wherever the person jumps to.
    for first in (0, 7000, 2500, len(LONG) - 10):
        r = await part(public, ticket, first)
        last = min(first + 1000, len(LONG)) - 1
        assert r.status_code == 206 and r.content == LONG[first : last + 1]
        assert r.headers["content-range"] == f"bytes {first}-{last}/{len(LONG)}"
    r = await part(public, ticket, len(LONG))
    assert r.status_code == 416
    assert await watched(public, address) == LONG


async def test_a_ticket_ends_and_goes_on_only_in_time(people, app):
    _, _, address, public = await setting(people)
    ticket = ok(await ticket_for(public, address))["ticket"]
    assert ok(await ticket_for(public, address, ticket))["ticket"] == ticket
    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE play_tickets SET expires_at = now() + interval '1 minute'"))
    ok(await ticket_for(public, address, ticket))
    async with app.state.engine.begin() as conn:
        left = await conn.scalar(text("SELECT expires_at - now() FROM play_tickets"))
        assert left > timedelta(minutes=14)
        await conn.execute(text("UPDATE play_tickets SET expires_at = now()"))
    assert (await part(public, ticket)).status_code == 404
    # Too late for this one: the page gets another.
    fresh = ok(await ticket_for(public, address, ticket))["ticket"]
    assert fresh != ticket and (await part(public, fresh)).status_code == 206
    assert (await part(public, ticket)).status_code == 404
    await periodic.tick(app.state.settings, app.state.session_factory)
    async with app.state.engine.connect() as conn:
        assert await conn.scalar(text("SELECT count(*) FROM play_tickets")) == 1


async def test_a_ticket_is_for_one_film_in_one_round(people):
    s, review, address, public = await setting(people)
    first = ok(await ticket_for(public, address))["ticket"]
    newer = LONG + b"\x01"
    film = ok(await add_film(s, newer), 201)["id"]
    where = f"{s.base}/reviews/{review['id']}/rounds"
    second = ok(await s.owner.post(where, json={"film_ids": [film]}), 201)
    link = f"/share/{second['links'][0]['token']}"
    # Offered for another film, or for the same film in another round, it is not taken over.
    other = ok(await ticket_for(public, f"{link}/films/{film}", first))["ticket"]
    old_film = address.rsplit("/", 1)[1]
    again = ok(await ticket_for(public, f"{link}/films/{old_film}", first))["ticket"]
    assert len({first, other, again}) == 3
    assert (await part(public, other, 9000)).content == newer[9000:10000]
    assert (await part(public, again, 9000)).content == LONG[9000:10000]
    # Nor is one of a client taken over by a member.
    mine = f"{s.base}/reviews/{review['id']}/films/{old_film}"
    assert ok(await ticket_for(s.owner, mine, first))["ticket"] != first


async def test_a_ticket_ends_with_the_link_while_the_film_plays(people):
    s, review, address, public = await setting(people)
    ticket = ok(await ticket_for(public, address))["ticket"]
    member = ok(
        await ticket_for(s.owner, f"{s.base}/reviews/{review['id']}/films/" + address[-36:])
    )
    assert (await part(public, ticket)).status_code == 206
    link_id = review["links"][0]["link_id"]
    assert (await s.owner.delete(f"{s.base}/share-links/{link_id}")).status_code in (200, 204)
    assert (await part(public, ticket, 1000)).status_code == 404
    assert (await ticket_for(public, address, ticket)).status_code == 404
    assert (await part(public, member["ticket"], 1000)).status_code == 206
    # A member's follows the review itself: it can be seen until its project is erased.
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    review = await s.owner.get(f"{s.base}/reviews/{review['id']}")
    assert (await part(public, member["ticket"], 2000)).status_code == 206
    assert review.status_code == 200


async def test_a_clients_ticket_ends_when_the_project_is_deleted(people):
    s, _, address, public = await setting(people)
    ticket = ok(await ticket_for(public, address))["ticket"]
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    assert (await part(public, ticket)).status_code == 404


async def test_a_ticket_ends_with_the_membership(people, app):
    s, review, address, _ = await setting(people)
    ticket = ok(
        await ticket_for(s.maker, f"{s.base}/reviews/{review['id']}/films/" + address[-36:])
    )["ticket"]
    assert (await part(s.maker, ticket)).status_code == 206
    async with app.state.engine.begin() as conn:
        await conn.execute(
            text("UPDATE memberships SET status = 'suspended' WHERE role = 'creator'")
        )
    assert (await part(s.maker, ticket)).status_code == 404


async def test_a_passcode_is_asked_for_the_ticket(people):
    s, review, address, public = await setting(people)
    body = {
        "permissions": ["view"],
        "passcode": "blue-door-7",
        "recipient_email": CLEO["email"],
        "recipient_name": "Cleo",
    }
    made = ok(await s.owner.post(f"{s.base}/reviews/{review['id']}/links", json=body), 201)
    closed = f"/share/{made['token']}/films/{address[-36:]}/ticket"
    assert (await public.post(closed, json={})).status_code == 401
    code = {"X-Share-Passcode": "blue-door-7"}
    r = await public.post(closed, json={}, headers=code)
    ticket = ok(r)["ticket"]
    assert (await part(public, ticket)).status_code == 206


async def test_a_ticket_is_written_down_nowhere(people, app, capsys):
    configure_logging("prod")  # the logger keeps the stream it is configured with
    s, _, address, public = await setting(people)
    ticket = ok(await ticket_for(public, address))["ticket"]
    await part(public, ticket)
    await part(public, "y" * 43)
    out = capsys.readouterr()
    configure_logging("test")
    assert ticket not in out.out + out.err and "y" * 43 not in out.out + out.err
    assert "/play/[token]" in out.out + out.err
    async with app.state.engine.connect() as conn:
        stored = await conn.scalar(text("SELECT token_hash FROM play_tickets"))
        tables = (
            await conn.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"))
        ).scalars()
        for table in tables.all():
            found = f'SELECT count(*) FROM "{table}" t WHERE t::text LIKE :part'  # noqa: S608
            assert await conn.scalar(text(found), {"part": f"%{ticket}%"}) == 0, table
    assert stored == security.hash_token(ticket)
    feed = await s.owner.get(f"{s.base}/activity")
    assert "ticket" not in feed.text


async def test_the_film_always_comes_from_this_address(people, app, monkeypatch):
    """The Windows app allows films from `<server>/play/` and nowhere else. A redirect, or an
    address of the storage (S3 can make one), would leave it with a black picture."""
    _, _, address, public = await setting(people)

    async def never(*_, **__):
        raise AssertionError("a film is not handed to the storage")

    monkeypatch.setattr(type(app.state.storage), "signed_url", never)
    monkeypatch.setattr(app.state.storage, "kind", "s3", raising=False)
    answer = ok(await ticket_for(public, address))
    assert set(answer) == {"ticket", "seconds"} and "/" not in answer["ticket"]
    r = await public.get(f"/play/{answer['ticket']}", follow_redirects=False)
    assert r.status_code == 200 and "location" not in r.headers and r.content == LONG
    r = await part(public, answer["ticket"])
    assert r.status_code == 206 and "location" not in r.headers

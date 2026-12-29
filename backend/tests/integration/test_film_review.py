"""Films under review (B6): the rendered file of a round, comments at a time, earlier rounds."""

import io
import zipfile
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.services import blob_gc, film_service, upload_service
from tests.integration.biz import PASSWORD, ok, run_jobs, save
from tests.integration.prod import Studio, make_delivery, make_review, studio
from tests.integration.test_library_media import MP4, WAV, begin, send_parts

pytestmark = pytest.mark.integration

FILM = "k_c2UGIeW1hw0s"
COMPOSITION = {
    "id": FILM,
    "name": "Spot",
    "width": 640,
    "height": 360,
    "fps": 25,
    "duration": 4,
    "background": "#000000",
    "motionBlur": {"enabled": True, "shutter": 180, "samples": 32},
    "layers": {},
    "layerOrder": [],
}
SUBTITLES = "WEBVTT\n\n00:00.000 --> 00:02.000\nOpen house on Sunday\n"
CLEO = {"name": "Cleo", "email": "cleo@example.com"}


@pytest.fixture(autouse=True)
def small_parts(monkeypatch):
    monkeypatch.setattr(upload_service, "PART_BYTES", 40)


async def with_film(s: Studio) -> None:
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    document["compositions"] = {FILM: COMPOSITION}
    ok(await save(s.owner, s.project, document))


async def add_film(s: Studio, data: bytes = MP4, who=None, **extra):
    who = who or s.owner
    upload = ok(await begin(s, data, who=who), 201)
    await send_parts(s, upload, data, who=who)
    body = {
        "upload_id": upload["id"],
        "project_id": s.project["id"],
        "composition_id": FILM,
        "name": "Spot",
        "width": 640,
        "height": 360,
        "fps": 25,
        "duration_ms": 4000,
        "subtitles": SUBTITLES,
        **extra,
    }
    return await who.post(f"{s.base}/reviews/films", json=body)


async def film_review(s: Studio, data: bytes = MP4) -> dict:
    film = ok(await add_film(s, data), 201)
    return await make_review(s, film_ids=[film["id"]], external=[CLEO])


async def ticket_for(who, address: str, current: str | None = None):
    return await who.post(f"{address}/ticket", json={"ticket": current})


async def watched(who, address: str) -> bytes:
    """All parts of the film, as a player reads them."""
    ticket = ok(await ticket_for(who, address))["ticket"]
    data, size = b"", 1
    while len(data) < size:
        r = await who.get(f"/play/{ticket}", headers={"Range": f"bytes={len(data)}-"})
        assert r.status_code == 206, r.text
        data, size = data + r.content, int(r.headers["content-range"].split("/")[1])
    return data


def at(start: int, end: int | None = None, body: str = "Slower here") -> dict:
    return {"body": body, "composition_id": FILM, "start_ms": start, "end_ms": end}


async def test_a_client_watches_the_film_and_comments_at_an_exact_time(people):
    s = await studio(people)
    await with_film(s)
    review = await film_review(s)
    link, public = f"/share/{review['links'][0]['token']}", people.client()
    shared = ok(await public.get(link))["review"]
    [film] = shared["films"]
    assert (film["duration_ms"], film["fps"], film["round"]) == (4000, 25, 1)
    assert film["subtitles"] == SUBTITLES
    assert await watched(public, f"{link}/films/{film['id']}") == MP4
    given = ok(await ticket_for(public, f"{link}/films/{film['id']}"))
    assert given["seconds"] == 15 * 60
    r = await public.get(f"/play/{given['ticket']}")
    assert r.status_code == 200 and r.content == MP4
    assert r.headers["content-type"] == "video/mp4"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["referrer-policy"] == "no-referrer"
    assert r.headers["cache-control"] == "no-store"
    # Jumping to a place asks for a part.
    r = await public.get(f"/play/{given['ticket']}", headers={"Range": "bytes=4-11"})
    assert r.status_code == 206 and r.content == MP4[4:12]
    assert r.headers["content-range"] == f"bytes 4-11/{len(MP4)}"

    comment = ok(await public.post(f"{link}/comments", json=at(1480)), 201)
    assert (comment["start_ms"], comment["end_ms"]) == (1480, None)
    ok(await public.post(f"{link}/comments", json=at(2000, 3500, "Too loud")), 201)
    rows = ok(await s.owner.get(f"{s.base}/reviews/{review['id']}/comments"))
    assert [(c["start_ms"], c["end_ms"]) for c in rows] == [(1480, None), (2000, 3500)]
    # The film stays the one that was rendered, whatever happens to the project.
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    document["compositions"][FILM]["duration"] = 9
    ok(await save(s.owner, s.project, document))
    assert ok(await public.get(link))["review"]["films"] == [film]


async def test_a_time_has_to_be_in_a_film_of_this_round(people):
    s = await studio(people)
    await with_film(s)
    review = await film_review(s)
    still = await make_review(s, title="Poster")
    where = f"{s.base}/reviews/{review['id']}/comments"
    link, public = f"/share/{review['links'][0]['token']}", people.client()
    for body, status in (
        (at(4001), 422),
        (at(100, 4001), 422),
        (at(200, 200), 422),
        (at(300, 200), 422),
        (at(-1), 422),
        ({**at(1), "composition_id": None}, 422),
        ({**at(1), "start_ms": None}, 422),
        ({**at(1), "composition_id": "k_other"}, 404),
        (at(4000), 201),
    ):
        assert (await s.owner.post(where, json=body)).status_code == status, body
        assert (await public.post(f"{link}/comments", json=body)).status_code == status, body
    r = await s.owner.post(f"{s.base}/reviews/{still['id']}/comments", json=at(1))
    assert r.status_code == 404


async def test_a_new_round_has_its_own_film_and_shows_the_earlier_one(people):
    s = await studio(people)
    await with_film(s)
    first = await film_review(s)
    newer = MP4 + b"\x01"
    film = ok(await add_film(s, newer), 201)
    where = f"{s.base}/reviews/{first['id']}"
    second = ok(await s.owner.post(f"{where}/rounds", json={"film_ids": [film["id"]]}), 201)
    public = people.client()
    link = f"/share/{second['links'][0]['token']}"
    films = ok(await public.get(link))["review"]["films"]
    assert [f["round"] for f in films] == [2, 1]
    got = [await watched(public, f"{link}/films/{f['id']}") for f in films]
    assert got == [newer, MP4]
    detail = ok(await s.owner.get(f"{s.base}/reviews/{second['id']}"))
    assert [f["round"] for f in detail["films"]] == [2, 1]
    where = f"{s.base}/reviews/{second['id']}/films"
    assert await watched(s.guest, f"{where}/{films[1]['id']}") == MP4
    # Somebody new was not asked in round one, and an unnamed link belongs to nobody.
    for extra in ({"recipient_email": "sam@example.com", "recipient_name": "Sam"}, {}):
        body = {"permissions": ["view"], **extra}
        made = ok(await s.owner.post(f"{s.base}/reviews/{second['id']}/links", json=body), 201)
        other = f"/share/{made['token']}"
        assert [f["round"] for f in ok(await public.get(other))["review"]["films"]] == [2]
        assert (await ticket_for(public, f"{other}/films/{films[1]['id']}")).status_code == 404


async def test_nobody_else_adds_or_watches_a_film(people):
    s = await studio(people)
    other = await studio(people, "z")
    await with_film(s)
    await with_film(other)
    review = await film_review(s)
    foreign = await film_review(other)
    film = ok(await s.owner.get(f"{s.base}/reviews/{review['id']}"))["films"][0]
    theirs = ok(await other.owner.get(f"{other.base}/reviews/{foreign['id']}"))["films"][0]
    public = people.client()
    file = f"/reviews/{review['id']}/films/{film['id']}"
    for r in (
        await ticket_for(other.owner, f"{s.base}{file}"),
        await ticket_for(other.owner, f"{other.base}{file}"),
        await ticket_for(other.owner, f"{other.base}/reviews/{foreign['id']}/films/{film['id']}"),
        await ticket_for(public, f"/share/{review['links'][0]['token']}/films/{theirs['id']}"),
        await ticket_for(public, f"/share/{'x' * 43}/films/{film['id']}"),
        await public.get(f"/play/{'x' * 43}"),
        await add_film(other, project_id=s.project["id"]),
        await add_film(s, composition_id="k_other"),
    ):
        assert r.status_code == 404, r.text
    assert (await ticket_for(public, f"{s.base}{file}")).status_code == 401
    # A guest gets no upload begun, and cannot use somebody else's either.
    assert (await begin(s, MP4, who=s.guest)).status_code == 403
    upload = ok(await begin(s, MP4), 201)
    await send_parts(s, upload, MP4)
    body = {
        "upload_id": upload["id"],
        "project_id": s.project["id"],
        "composition_id": FILM,
        "name": "Spot",
        "width": 640,
        "height": 360,
        "fps": 25,
        "duration_ms": 4000,
    }
    for who, status in ((s.guest, 403), (s.maker, 404), (other.owner, 404)):
        r = await who.post(f"{s.base}/reviews/films", json=body)
        assert r.status_code in (status, 404), r.text
    # A film in waiting belongs to whoever added it, and is used once.
    waiting = ok(await add_film(s), 201)["id"]
    for who, base, project in (
        (s.maker, s.base, s.project),
        (other.owner, other.base, other.project),
    ):
        body = {"project_id": project["id"], "title": "Mine", "film_ids": [waiting]}
        assert (await who.post(f"{base}/reviews", json=body)).status_code == 404
    await make_review(s, film_ids=[waiting])
    again = {"project_id": s.project["id"], "title": "Again", "film_ids": [waiting]}
    assert (await s.owner.post(f"{s.base}/reviews", json=again)).status_code == 404
    # A delivery's link shows no films.
    delivery, _ = await make_delivery(s)
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    sent = {"override_reason": "x", "recipients": [{"email": CLEO["email"]}]}
    sent = ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json=sent))
    r = await ticket_for(public, f"/share/{sent['links'][0]['token']}/films/{film['id']}")
    assert r.status_code == 404


async def test_only_a_film_with_right_subtitles_is_taken(people):
    s = await studio(people)
    await with_film(s)
    assert (await add_film(s, WAV)).status_code == 415
    assert (await add_film(s, subtitles="<script>")).status_code == 422
    one, two = ok(await add_film(s), 201)["id"], ok(await add_film(s), 201)["id"]
    body = {"project_id": s.project["id"], "title": "Twice", "film_ids": [one, two]}
    assert (await s.owner.post(f"{s.base}/reviews", json=body)).status_code == 422


async def test_an_unused_film_goes_and_a_used_one_stays(people, app):
    s = await studio(people)
    await with_film(s)
    await film_review(s)
    ok(await add_film(s, MP4 + b"\x02"), 201)
    later = datetime.now(UTC) + timedelta(days=3)
    async with app.state.session_factory() as session, session.begin():
        await film_service.purge(session, later)
    await blob_gc.collect(
        app.state.storage,
        app.state.session_factory,
        timedelta(hours=72),
        now=later + timedelta(days=9),
    )
    async with app.state.engine.connect() as conn:
        films = (
            await conn.execute(
                text("SELECT b.bytes FROM review_films f JOIN blobs b ON b.id = f.blob_id")
            )
        ).all()
        left = await conn.scalar(text("SELECT count(*) FROM blobs WHERE mime = 'video/mp4'"))
    assert [f.bytes for f in films] == [len(MP4)] and left == 1


async def test_films_are_in_the_archive_and_go_with_the_organisation(people, app):
    s = await studio(people)
    await with_film(s)
    await film_review(s)
    ok(await add_film(s, MP4 + b"\x03"), 201)  # one is still waiting
    asked = ok(await s.owner.post(f"{s.base}/takeouts"), 202)
    await run_jobs(app)
    r = await s.owner.get(f"{s.base}/takeouts/{asked['id']}/file")
    with zipfile.ZipFile(io.BytesIO(r.content)) as archive:
        [name] = [n for n in archive.namelist() if n.startswith("reviews/")]
        assert name.endswith("round 1/Spot.mp4") and archive.read(name) == MP4
    assert (await s.owner.delete(s.base)).status_code == 204
    r = await s.owner.post(f"/deleted/organisations/{s.org}/erase", json={"password": PASSWORD})
    assert r.status_code == 202, r.text
    await run_jobs(app)
    async with app.state.engine.connect() as conn:
        assert await conn.scalar(text("SELECT count(*) FROM review_films")) == 0

"""What a link gives away: drawn pages and their own files, never the project (ADR-0043)."""

import json
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.services import blob_gc, client_view
from tests.integration.biz import ok, png, save
from tests.integration.prod import (
    add_view,
    make_delivery,
    make_review,
    send_view,
    studio,
    upload_file,
    view_zip,
)
from tests.integration.test_record_more import document, place

pytestmark = pytest.mark.integration

CLEO = {"name": "Cleo", "email": "cleo@example.com"}
SECRET = "Not for the client"


async def with_secrets(s):
    """The design has a hidden element with a name, and a second page. The view has neither."""
    doc = await place(s, "Price 9.90", "Spring sale")
    page = doc["pageOrder"][0]
    title = doc["nodes"]["n_title0000001"]
    title["name"] = f"{SECRET}: layer name"
    hidden = {**title, "id": "n_hidden000001", "hidden": True, "props": {**title["props"]}}
    hidden["props"]["text"] = f"{SECRET}: hidden words"
    doc["nodes"]["n_hidden000001"] = hidden
    doc["nodes"]["n_block0000001"]["children"].append("n_hidden000001")
    ok(await save(s.owner, s.project, doc))
    return page


def clean_zip(doc: dict) -> bytes:
    shown = json.loads(json.dumps(doc))
    for node in shown["nodes"].values():
        node["children"] = [c for c in node["children"] if c != "n_hidden000001"]
    return view_zip(shown)


async def test_every_answer_of_a_link_is_free_of_what_is_not_shown(people):
    s = await studio(people)
    page = await with_secrets(s)
    first = ok(await send_view(s, clean_zip(await document(s))), 201)["id"]
    review = await make_review(s, external=[CLEO], view_id=first)
    public = people.client()
    link = f"/share/{review['links'][0]['token']}"
    asked = {"body": "Bigger", "page_id": page, "node_id": "n_title0000001"}
    ok(await public.post(f"{link}/comments", json=asked), 201)

    doc = await document(s)
    doc["nodes"]["n_title0000001"]["props"]["text"] = "Summer sale"
    doc["nodes"]["n_hidden000001"]["props"]["text"] = f"{SECRET}: other hidden words"
    ok(await save(s.owner, s.project, doc))
    view = {"view_id": ok(await send_view(s, clean_zip(await document(s))), 201)["id"]}
    second = ok(await s.owner.post(f"{s.base}/reviews/{review['id']}/rounds", json=view), 201)
    link = f"/share/{second['links'][0]['token']}"
    earlier = ok(await public.get(f"{link}/earlier"))
    [entry] = earlier["entries"]
    assert entry["state"] == "changed" and entry["part"].startswith("Spring sale")
    assert [c["after"] for c in entry["changes"]] == ["Summer sale"]
    assert earlier["others"] == [] and earlier["total"] == 0
    # The team is told of the hidden one as well.
    team = ok(await s.owner.get(f"{s.base}/reviews/{second['id']}/earlier-comments"))
    assert SECRET in json.dumps(team["others"])

    paths = ["", "/pages", "/earlier", "/comments", f"/rounds/{review['id']}/pages"]
    for path in paths:
        r = await public.get(f"{link}{path}")
        assert r.status_code == 200, path
        assert SECRET not in r.text and s.asset["sha256"] not in r.text, path


async def test_what_became_visible_is_new_to_the_client(people):
    s = await studio(people)
    await with_secrets(s)
    first = ok(await send_view(s, clean_zip(await document(s))), 201)["id"]
    review = await make_review(s, external=[CLEO], view_id=first)
    doc = await document(s)
    doc["nodes"]["n_hidden000001"].pop("hidden")
    doc["nodes"]["n_hidden000001"]["props"]["text"] = "Open on Sunday"
    ok(await save(s.owner, s.project, doc))
    view = {"view_id": await add_view(s)}
    second = ok(await s.owner.post(f"{s.base}/reviews/{review['id']}/rounds", json=view), 201)
    r = await people.client().get(f"/share/{second['links'][0]['token']}/earlier")
    [change] = ok(r)["others"]
    assert (change["change"], change["before"], change["after"]) == ("added", "", "Open on Sunday")
    assert SECRET not in r.text


async def test_an_old_link_waits_says_so_and_works_again(people):
    s = await studio(people)
    await place(s)
    review = await make_review(s, external=[CLEO])
    public = people.client()
    link = f"/share/{review['links'][0]['token']}"
    ok(await public.post(f"{link}/comments", json={"body": "Said before"}), 201)
    for path in ("/pages", "/files/f1.png", "/pages"):
        r = await public.get(f"{link}{path}")
        assert r.status_code == 409 and r.json()["error"]["code"] == "client_view_missing"
        assert "are kept" in r.json()["error"]["message"]
    assert [c["body"] for c in ok(await public.get(f"{link}/comments"))] == ["Said before"]
    ok(await public.get(f"{link}/earlier"))
    notices = ok(await s.owner.get("/notifications"))["items"]
    assert [n["kind"] for n in notices].count("review.view_missing") == 1  # told once

    assert [r["id"] for r in ok(await s.maker.get(f"{s.base}/reviews/waiting"))] == [review["id"]]
    assert ok(await s.guest.get(f"{s.base}/reviews/waiting")) == []
    # Anybody of the team who may edit prepares it, from the design as it was then.
    shown = view_zip(await document(s))
    await place(s, "Price 99", "Later words")
    ok(await send_view(s, shown, s.maker, review_id=review["id"]), 201)
    assert "Later words" not in ok(await public.get(f"{link}/pages"))["pages"][0]["html"]
    assert ok(await s.owner.get(f"{s.base}/reviews/waiting")) == []
    r = await send_view(s, shown, review_id=review["id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "client_view_exists"


async def test_nothing_is_called_unchanged_before_both_rounds_are_prepared(people):
    """Rounds from before 0.5.0 have no view. What was shown is then not known."""
    s = await studio(people)
    doc = await place(s, "Price 9.90", "Spring sale")
    then = view_zip(await document(s))
    first = await make_review(s, external=[CLEO])
    public = people.client()
    asked = {"body": "Dearer", "page_id": doc["pageOrder"][0], "node_id": "n_price0000001"}
    link = f"/share/{first['links'][0]['token']}"
    ok(await public.post(f"{link}/comments", json=asked), 201)
    await place(s, "Price 11.90", "Spring sale")
    second = ok(await s.owner.post(f"{s.base}/reviews/{first['id']}/rounds", json={}), 201)
    link = f"/share/{second['links'][0]['token']}"
    nothing = {"since": None, "entries": [], "others": [], "total": 0}
    assert ok(await public.get(f"{link}/earlier")) == nothing
    ok(await send_view(s, view_zip(await document(s)), review_id=second["id"]), 201)
    assert ok(await public.get(f"{link}/earlier")) == nothing
    ok(await send_view(s, then, review_id=first["id"]), 201)
    [entry] = ok(await public.get(f"{link}/earlier"))["entries"]
    assert entry["state"] == "changed"
    assert [(c["before"], c["after"]) for c in entry["changes"]] == [("Price 9.90", "Price 11.90")]


async def test_only_links_that_still_work_wait(people):
    s = await studio(people)
    first = await make_review(s, external=[CLEO])
    second = ok(await s.owner.post(f"{s.base}/reviews/{first['id']}/rounds", json={}), 201)
    await make_review(s)  # nobody outside sees this one
    waiting = {r["id"] for r in ok(await s.owner.get(f"{s.base}/reviews/waiting"))}
    assert waiting == {first["id"], second["id"]}
    for review in (first, second):
        url = f"{s.base}/share-links/{review['links'][0]['link_id']}"
        assert (await s.owner.delete(url)).status_code in (200, 204)
    assert ok(await s.owner.get(f"{s.base}/reviews/waiting")) == []


async def test_who_may_add_a_view_and_to_what(people):
    s = await studio(people)
    other = await studio(people, "other")
    data = view_zip(await document(s))
    review = await make_review(s, external=[CLEO])
    for who, status in ((other.owner, 404), (s.guest, 403)):
        upload = await who.post(
            f"{s.base}/reviews/views",
            json={"upload_id": s.org, "project_id": s.project["id"], "revision": 1},
        )
        assert upload.status_code in (status, 404)
    # Into another organisation, by its own person: neither its review nor its project.
    for what in (
        {"review_id": review["id"]},
        {"project_id": s.project["id"], "revision": 2},
        {"project_id": other.project["id"], "revision": 999},
        {},
    ):
        r = await other.owner.post(
            f"{other.base}/reviews/views",
            json={"upload_id": await upload_file(other, data), **what},
        )
        assert r.status_code in (404, 409, 422), r.text

    # One's own only, once, and drawn from what the round froze.
    mine = await add_view(s)
    body = {"project_id": s.project["id"], "title": "Mine", "view_id": mine}
    assert (await s.maker.post(f"{s.base}/reviews", json=body)).status_code == 404
    await place(s, "Price 1", "Changed meanwhile")
    r = await s.owner.post(f"{s.base}/reviews", json=body)
    assert r.status_code == 409 and r.json()["error"]["code"] == "project_changed"
    fresh = {**body, "view_id": await add_view(s)}
    ok(await s.owner.post(f"{s.base}/reviews", json=fresh), 201)
    assert (await s.owner.post(f"{s.base}/reviews", json=fresh)).status_code == 404

    # Pages the project does not have, and files no page names.
    doc = await document(s)
    foreign = json.loads(json.dumps(doc).replace(doc["pageOrder"][0], "p_elsewhere"))
    now = ok(await s.owner.get(f"/projects/{s.project['id']}"))
    what = {"project_id": now["id"], "revision": now["revision"]}
    assert (await send_view(s, view_zip(foreign), **what)).status_code == 404
    assert (await send_view(s, b"PK\x03\x04nothing", **what)).status_code == 422


async def test_views_stay_inside_the_organisation(people, app):
    s = await studio(people)
    other = await studio(people, "other")
    await make_review(s, external=[CLEO], view_id=await add_view(s, {"f1.png": png((1, 2, 3))}))
    async with app.state.engine.begin() as conn:
        for org, count in ((s.org, 1), (other.org, 0)):
            await conn.execute(text("SET LOCAL ROLE rune_app"))
            await conn.execute(text("SELECT set_config('app.org_id', :o, true)"), {"o": org})
            for table in ("review_views", "review_view_files"):
                assert await conn.scalar(text(f"SELECT count(*) FROM {table}")) == count  # noqa: S608
            await conn.execute(text("RESET ROLE"))


async def test_a_deliverys_link_and_a_wrong_passcode_show_no_pages(people):
    s = await studio(people)
    review = await make_review(s, view_id=await add_view(s))
    public = people.client()
    locked = {"permissions": ["view"], "passcode": "open sesame"}
    made = ok(await s.owner.post(f"{s.base}/reviews/{review['id']}/links", json=locked), 201)
    for path in ("/pages", "/files/f1.png"):
        assert (await public.get(f"/share/{made['token']}{path}")).status_code == 401
    delivery, _ = await make_delivery(s)
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    sent = {"override_reason": "x", "recipients": [{"email": CLEO["email"]}]}
    sent = ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json=sent))
    for path in ("/pages", "/files/f1.png"):
        r = await public.get(f"/share/{sent['links'][0]['token']}{path}")
        assert r.status_code == 404


async def test_unused_views_go_and_used_files_stay(people, app):
    s = await studio(people)
    used, unused = png((9, 9, 9)), png((8, 8, 8))
    await make_review(s, external=[CLEO], view_id=await add_view(s, {"f1.png": used}))
    await add_view(s, {"f1.png": unused})
    later = datetime.now(UTC) + timedelta(days=3)
    async with app.state.session_factory() as session, session.begin():
        await client_view.purge(session, later)
    await blob_gc.collect(
        app.state.storage,
        app.state.session_factory,
        timedelta(hours=72),
        now=later + timedelta(days=9),
    )
    async with app.state.engine.connect() as conn:
        assert await conn.scalar(text("SELECT count(*) FROM review_views")) == 1
        rows = text("SELECT count(*) FROM review_view_files f JOIN blobs b ON b.id = f.blob_id")
        assert await conn.scalar(rows) == 1

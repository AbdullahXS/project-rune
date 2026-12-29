"""Asked, changed, approved: what was changed for a comment, and what a client may see of it."""

import pytest
from sqlalchemy import text

from tests.integration.biz import ok, png
from tests.integration.prod import add_view, make_review, studio
from tests.integration.test_record_more import document, place

pytestmark = pytest.mark.integration

CLEO = {"name": "Cleo", "email": "cleo@example.com"}
DAN = {"name": "Dan", "email": "dan@example.com"}


async def rounds(people):
    """Two rounds. In the first Cleo asks for another price; Dan and the team say something too.
    In the second the price and the heading are different."""
    s = await studio(people)
    await place(s, "Price 9.90", "Spring sale")
    page = (await document(s))["pageOrder"][0]
    first = await make_review(s, external=[CLEO, DAN], view_id=await add_view(s))
    public = people.client()
    links = {link["recipient_email"]: f"/share/{link['token']}" for link in first["links"]}
    price = {"page_id": page, "node_id": "n_price0000001"}
    title = {"page_id": page, "node_id": "n_title0000001"}
    for link, body, where in (
        (links[CLEO["email"]], "Raise the price", price),
        (links[DAN["email"]], "Dan's remark", title),
    ):
        ok(await public.post(f"{link}/comments", json={"body": body, **where}), 201)
    url = f"{s.base}/reviews/{first['id']}/comments"
    internal = {"body": "They will not pay that", "internal": True, **price}
    ok(await s.owner.post(url, json=internal), 201)
    await place(s, "Price 11.90", "Summer sale")
    view = {"view_id": await add_view(s)}
    second = ok(await s.owner.post(f"{s.base}/reviews/{first['id']}/rounds", json=view), 201)
    now = {link["recipient_email"]: f"/share/{link['token']}" for link in second["links"]}
    return s, first, second, now, public


async def test_resolving_a_comment_writes_down_what_changed(people):
    s = await studio(people)
    other = await studio(people, "other")
    await place(s, "Price 9.90")
    page = (await document(s))["pageOrder"][0]
    review = await make_review(s)
    comments = f"{s.base}/reviews/{review['id']}/comments"
    where = {"page_id": page, "node_id": "n_price0000001"}
    asked = ok(await s.owner.post(comments, json={"body": "Raise it", **where}), 201)
    kept = ok(
        await s.owner.post(
            comments, json={"body": "Good", "page_id": page, "node_id": "n_title0000001"}
        ),
        201,
    )
    assert asked["changed"] is None
    await place(s, "Price 11.90")
    done = ok(await s.owner.post(f"{comments}/{asked['id']}/resolve", json={"resolved": True}))
    [change] = done["changed"]["objects"]
    assert (change["node_id"], change["what"]) == ("n_price0000001", ["words"])
    assert (change["before"], change["after"]) == ("Price 9.90", "Price 11.90")
    # Nothing was done about the other one, and that is written down as well.
    done = ok(await s.owner.post(f"{comments}/{kept['id']}/resolve", json={"resolved": True}))
    assert done["changed"]["objects"] == [] and done["changed"]["total"] == 0

    # What was written down stays, also when the design goes on; reopening removes it.
    await place(s, "Price 12.90")
    rows = {c["id"]: c for c in ok(await s.owner.get(comments))}
    assert rows[asked["id"]]["changed"]["objects"][0]["after"] == "Price 11.90"
    back = ok(await s.owner.post(f"{comments}/{asked['id']}/resolve", json={"resolved": False}))
    assert back["changed"] is None
    again = ok(await s.owner.post(f"{comments}/{asked['id']}/resolve", json={"resolved": True}))
    assert again["changed"]["objects"][0]["after"] == "Price 12.90"

    r = await other.owner.post(f"{comments}/{asked['id']}/resolve", json={"resolved": True})
    assert r.status_code == 404
    r = await other.owner.get(comments)
    assert r.status_code == 404


async def test_the_record_is_kept_inside_the_organisation(people, app):
    s = await studio(people)
    other = await studio(people, "other")
    await place(s)
    review = await make_review(s)
    comments = f"{s.base}/reviews/{review['id']}/comments"
    asked = ok(await s.owner.post(comments, json={"body": "Hm"}), 201)
    ok(await s.owner.post(f"{comments}/{asked['id']}/resolve", json={"resolved": True}))
    async with app.state.engine.begin() as conn:
        for org, count in ((s.org, 1), (other.org, 0)):
            await conn.execute(text("SET LOCAL ROLE rune_app"))
            await conn.execute(text("SELECT set_config('app.org_id', :o, true)"), {"o": org})
            assert await conn.scalar(text("SELECT count(*) FROM comment_changes")) == count
            await conn.execute(text("RESET ROLE"))


async def test_a_client_sees_what_they_asked_and_what_else_changed(people):
    _, _, _, now, public = await rounds(people)
    seen = ok(await public.get(f"{now[CLEO['email']]}/earlier"))
    assert seen["since"] == 1
    [entry] = seen["entries"]
    assert (entry["body"], entry["state"], entry["round"]) == ("Raise the price", "changed", 1)
    [change] = entry["changes"]
    assert (change["before"], change["after"]) == ("Price 9.90", "Price 11.90")
    # The heading changed as well. Nobody hides that from the person who did not ask for it.
    assert [c["after"] for c in seen["others"]] == ["Summer sale"] and seen["total"] == 1
    raw = str(seen)
    assert "They will not pay that" not in raw and "Dan" not in raw

    theirs = ok(await public.get(f"{now[DAN['email']]}/earlier"))
    assert [e["body"] for e in theirs["entries"]] == ["Dan's remark"]


async def test_what_was_written_down_for_the_team_never_reaches_a_client(people):
    """It is compared with the design as it is now, which the client has not been shown."""
    s, _, second, now, public = await rounds(people)
    link = now[CLEO["email"]]
    page = (await document(s))["pageOrder"][0]
    where = {"page_id": page, "node_id": "n_price0000001"}
    made = ok(await public.post(f"{link}/comments", json={"body": "Lower", **where}), 201)
    await place(s, "Price 5.00 (secret)", "Summer sale")
    url = f"{s.base}/reviews/{second['id']}/comments/{made['id']}/resolve"
    assert ok(await s.owner.post(url, json={"resolved": True}))["changed"]["total"] == 1
    for path in ("", "/comments", "/earlier", "/pages"):
        r = await public.get(f"{link}{path}")
        assert r.status_code == 200 and "secret" not in r.text


async def test_a_client_opens_earlier_rounds_only_where_they_were_asked(people):
    s, first, second, now, public = await rounds(people)
    link = now[CLEO["email"]]
    before = ok(await public.get(f"{link}/rounds/{first['id']}/pages"))["pages"]
    assert "Price 9.90" in before[0]["html"] and "Price 11.90" not in before[0]["html"]
    # The round itself is not an earlier one, and nor is a review of something else.
    unrelated = await make_review(s, external=[CLEO])
    for review in (second["id"], unrelated["id"]):
        assert (await public.get(f"{link}/rounds/{review}/pages")).status_code == 404

    # Somebody who gets only this round learns nothing about the first one.
    body = {"permissions": ["view"], "recipient_email": "eve@example.com"}
    made = ok(await s.owner.post(f"{s.base}/reviews/{second['id']}/links", json=body), 201)
    eve = f"/share/{made['token']}"
    assert ok(await public.get(f"{eve}/earlier")) == {
        "since": None,
        "entries": [],
        "others": [],
        "total": 0,
    }
    assert (await public.get(f"{eve}/rounds/{first['id']}/pages")).status_code == 404


async def test_a_withdrawn_or_locked_link_shows_nothing_of_earlier_rounds(people):
    s, first, second, now, public = await rounds(people)
    link = now[CLEO["email"]]
    assert (await public.get("/share/not-a-token/earlier")).status_code == 404
    share = next(x for x in second["links"] if x["recipient_email"] == CLEO["email"])
    r = await s.owner.delete(f"{s.base}/share-links/{share['link_id']}")
    assert r.status_code in (200, 204)
    for path in ("/earlier", f"/rounds/{first['id']}/pages"):
        assert (await public.get(f"{link}{path}")).status_code == 404


async def test_a_picture_of_an_earlier_round_is_given_to_who_saw_it(people):
    """Another picture is in the second round, under the same name."""
    s = await studio(people)
    await place(s)
    old, new = png((10, 120, 200)), png((200, 20, 10))
    first = await make_review(s, external=[CLEO], view_id=await add_view(s, {"f1.png": old}))
    view = {"view_id": await add_view(s, {"f1.png": new})}
    second = ok(await s.owner.post(f"{s.base}/reviews/{first['id']}/rounds", json=view), 201)
    link = f"/share/{second['links'][0]['token']}"
    public = people.client()
    assert (await public.get(f"{link}/files/f1.png")).content == new
    r = await public.get(f"{link}/rounds/{first['id']}/files/f1.png")
    assert r.status_code == 200 and r.content == old
    assert (await public.get(f"{link}/files/f2.png")).status_code == 404
    sha = s.asset["sha256"]
    for path in (f"files/{sha}", f"assets/{sha}", "document"):
        assert (await public.get(f"{link}/{path}")).status_code == 404

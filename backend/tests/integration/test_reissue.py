"""Change it once: find every file it touched, make those again, and send them in one go."""

import re

import pytest
from sqlalchemy import text

from app.services import delivery_search
from tests.integration.biz import file_part, join, make_project, make_workspace, ok, png, save
from tests.integration.prod import Studio, studio

pytestmark = pytest.mark.integration

OLD, NEW = "Call 030 123 456", "Call 030 999 888"


def node(page_id: str, part: str) -> str:
    return f"n_{page_id[2:]}{part}"


def add_page(document: dict, page_id: str, text: str, colour: str = "#C81E1E") -> None:
    """A copy of the first page with one line of text."""
    first = next(iter(document["pages"].values()))
    root = {**document["nodes"][first["rootId"]], "id": node(page_id, "root"), "children": []}
    line = {
        "id": node(page_id, "line"),
        "type": "text",
        "parentId": node(page_id, "sect"),
        "children": [],
        "props": {"text": text},
        "style": {"base": {"color": colour}},
    }
    section = {**line, "id": node(page_id, "sect"), "type": "section", "parentId": root["id"]}
    section |= {"props": {}, "children": [line["id"]], "style": {"base": {}}}
    root["children"] = [section["id"]]
    for each in (root, section, line):
        document["nodes"][each["id"]] = each
    document["pages"][page_id] = {
        **first,
        "id": page_id,
        "name": page_id,
        "slug": page_id.replace("_", "-").lower(),
        "rootId": root["id"],
    }
    if page_id not in document["pageOrder"]:
        document["pageOrder"].append(page_id)


PAGES = {"p_flyer000001": OLD, "p_poster00001": OLD, "p_card0000001": "No number here"}


async def write(s: Studio, texts: dict[str, str]) -> None:
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    for page_id, line in texts.items():
        add_page(document, page_id, line)
    ok(await save(s.owner, s.project, document))


async def deliver(s: Studio, pages=tuple(PAGES), email="cleo@example.com", **extra) -> dict:
    """A sent delivery with one picture of each page: its id, its files and its link."""
    body = {"workspace_id": s.ws, "title": "Print set", **extra}
    delivery = ok(await s.owner.post(f"{s.base}/deliveries", json=body), 201)["id"]
    for index, page in enumerate(pages):
        ok(
            await s.owner.post(
                f"{s.base}/deliveries/{delivery}/items",
                files=file_part(png((index, 2, 3), (16, 9))),
                data={
                    "name": page[2:].rstrip("01"),
                    "project_id": s.project["id"],
                    "page_id": page,
                    "export": "png",
                },
            ),
            201,
        )
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    sent = ok(
        await s.owner.post(
            f"{s.base}/deliveries/{delivery}/send",
            json={"recipients": [{"email": email, "name": "Cleo"}], "override_reason": "agreed"},
        )
    )
    record = ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))
    return {"id": delivery, "items": record["items"], "token": sent["links"][0]["token"]}


async def outdated(s: Studio, who=None, **query) -> dict:
    return ok(await (who or s.owner).get(f"{s.base}/deliveries/outdated", params=query))


async def found(s: Studio, who=None, **query) -> list[str]:
    page = ok(await (who or s.owner).get(f"{s.base}/deliveries/files", params=query))
    return sorted(i["name"] for i in page["items"])


async def renew(s: Studio, draft: str, item: str, colour=(9, 9, 9), **extra):
    return await s.owner.post(
        f"{s.base}/deliveries/{draft}/items",
        files=file_part(png(colour, (16, 9))),
        data={"renews_item_id": item, **extra},
    )


async def test_a_changed_number_lists_two_of_three_files_and_both_are_sent_again(people):
    s = await studio(people)
    await write(s, PAGES)
    old = await deliver(s)
    assert (await outdated(s))["total"] == 0

    # Moving a heading changes no content, so nothing is out of date.
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    document["nodes"][node("p_flyer000001", "line")]["style"]["base"]["textAlign"] = "center"
    ok(await save(s.owner, s.project, document))
    assert (await outdated(s))["total"] == 0

    await write(s, {"p_flyer000001": NEW, "p_poster00001": NEW})
    listed = await outdated(s)
    assert listed["total"] == 2 and listed["unchecked"] == 0
    assert [i["name"] for i in listed["items"]] == ["flyer", "poster"]
    for entry in listed["items"]:
        assert entry["changes"] == [
            {"kind": "text", "label": OLD, "from_value": OLD, "to_value": NEW}
        ]
        assert entry["remakable"] and entry["draft_id"] is None
        assert entry["recipients"] == [{"name": "Cleo", "email": "cleo@example.com"}]
        assert entry["client"] == "acme co" and entry["project_name"]

    chosen = [i["item_id"] for i in listed["items"]]
    [draft] = ok(await s.owner.post(f"{s.base}/deliveries/reissue", json={"item_ids": chosen}), 201)
    assert draft["status"] == "draft" and draft["replaces_id"] == old["id"]
    assert [i["name"] for i in draft["items"]] == ["card"] and draft["items"][0]["carried"]
    assert [m["name"] for m in draft["missing"]] == ["flyer", "poster"]
    assert {i["draft_id"] for i in (await outdated(s))["items"]} == {draft["id"]}
    # Nothing is sent by itself, and nothing incomplete can be sent.
    r = await s.owner.post(f"{s.base}/deliveries/{draft['id']}/ready")
    assert r.status_code == 409 and r.json()["error"]["code"] == "renewals_missing"
    r = await s.owner.post(f"{s.base}/deliveries/reissue", json={"item_ids": chosen})
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_started"

    for n, item in enumerate(chosen):
        url = f"{s.base}/deliveries/{old['id']}/items/{item}/source"
        then, now = ok(await s.owner.get(url)), ok(await s.owner.get(f"{url}?today=true"))
        words = [
            d["document"]["nodes"][node(d["page_id"], "line")]["props"]["text"] for d in (then, now)
        ]
        assert words == [OLD, NEW] and now["export"] == "png" and now["revision"] > then["revision"]
        made = ok(await renew(s, draft["id"], item, (n, 9, 9), revision=now["revision"]), 201)
        assert made["renews_id"] == item and not made["carried"]

    send = {"delivery_ids": [draft["id"]]}
    r = await s.owner.post(f"{s.base}/deliveries/send-together", json=send)
    assert r.status_code == 409 and r.json()["error"]["code"] == "unapproved_items"
    [sent] = ok(
        await s.owner.post(
            f"{s.base}/deliveries/send-together", json={**send, "override_reason": "by phone"}
        )
    )
    assert [link["recipient_email"] for link in sent["links"]] == ["cleo@example.com"]

    record = ok(await s.owner.get(f"{s.base}/deliveries/{draft['id']}"))
    assert [i["name"] for i in record["items"]] == ["flyer", "poster", "card"]
    assert {i["state"] for i in record["items"]} == {"current"}
    assert (await outdated(s))["total"] == 0

    # The client opens the link they were given first.
    public = people.client()
    shown = ok(await public.get(f"/share/{old['token']}"))["delivery"]
    assert shown["replaced_at"] is not None
    latest = ok(await public.get(f"/share/{old['token']}?latest=true"))["delivery"]
    assert [i["id"] for i in latest["items"]] == [i["id"] for i in record["items"]]
    for shown_item in latest["items"]:
        got = await public.get(
            f"/share/{old['token']}/items/{shown_item['id']}/download?latest=true"
        )
        assert got.status_code == 200
    was = ok(await s.owner.get(f"{s.base}/deliveries/{old['id']}"))
    assert {i["state"] for i in was["items"]} == {"replaced"}


async def send(s: Studio, draft: str) -> dict:
    ok(await s.owner.post(f"{s.base}/deliveries/{draft}/ready"))
    ok(await s.owner.post(f"{s.base}/deliveries/{draft}/send", json={"override_reason": "agreed"}))
    return ok(await s.owner.get(f"{s.base}/deliveries/{draft}"))


async def again(s: Studio, items: list[dict], number: int) -> dict:
    """These files made anew and sent."""
    body = {"item_ids": [i["id"] for i in items]}
    [draft] = ok(await s.owner.post(f"{s.base}/deliveries/reissue", json=body), 201)
    for index, item in enumerate(items):
        ok(await renew(s, draft["id"], item["id"], (number, index, 9)), 201)
    return await send(s, draft["id"])


def numbers(items: list[dict]) -> dict[str, str]:
    return {i["name"]: re.search(r"_(v\d+)\.png$", i["path"])[1] for i in items}


async def test_a_changed_file_counts_on_and_an_unchanged_one_keeps_its_name(people):
    s = await studio(people)
    await write(s, PAGES)
    first = await deliver(s)
    assert numbers(first["items"]) == {"flyer": "v1", "poster": "v1", "card": "v1"}
    names = {i["name"]: i["path"] for i in first["items"]}

    second = await again(s, first["items"][:2], 40)
    assert numbers(second["items"]) == {"flyer": "v2", "poster": "v2", "card": "v1"}
    third = await again(s, second["items"][:1], 50)
    assert numbers(third["items"]) == {"flyer": "v3", "poster": "v2", "card": "v1"}
    assert third["items"][2]["path"] == names["card"]
    # What was sent before is as it was.
    before = ok(await s.owner.get(f"{s.base}/deliveries/{first['id']}"))
    assert {i["name"]: i["path"] for i in before["items"]} == names

    # The client sees which files are new, and since when, under the link of the first time.
    shared = people.client()
    link = f"/share/{first['token']}"
    assert [i["renewed_at"] for i in ok(await shared.get(link))["delivery"]["items"]] == [None] * 3
    latest = ok(await shared.get(link, params={"latest": True}))["delivery"]
    assert {i["path"].split("_")[-3]: i["renewed_at"] for i in latest["items"]} == {
        "flyer": latest["sent_at"],
        "poster": second["sent_at"],
        "card": None,
    }


async def test_a_file_counts_on_when_its_name_changes(people):
    s = await studio(people)
    await write(s, PAGES)
    first = await deliver(s)
    ok(await s.owner.patch(f"/projects/{s.project['id']}", json={"name": "Autumn"}))
    second = await again(s, first["items"][:1], 40)
    assert "Autumn" in second["items"][0]["path"]
    assert numbers(second["items"]) == {"flyer": "v2", "poster": "v1", "card": "v1"}
    assert second["items"][1]["path"] == first["items"][1]["path"]


async def test_two_files_of_one_name_never_share_a_name(people):
    s = await studio(people)
    await write(s, PAGES)
    first = await deliver(s, ("p_flyer000001", "p_flyer000001"))
    assert [i["path"][-7:] for i in first["items"]] == ["_v1.png", "_v2.png"]
    one = await again(s, first["items"][:1], 40)
    assert [i["path"][-7:] for i in one["items"]] == ["_v3.png", "_v2.png"]
    both = await again(s, one["items"], 50)
    ever = [i["path"] for d in (first, one, both) for i in d["items"]]
    assert len(set(ever)) == 5  # the second file went out twice unchanged
    assert not {i["path"] for i in both["items"]} & {i["path"] for i in one["items"]}


async def test_a_delivery_from_before_the_link_between_versions(people, app):
    """Sent and replaced when files did not yet say which one they take the place of."""
    s = await studio(people)
    await write(s, PAGES)
    first = await deliver(s, ("p_flyer000001",))
    second = await deliver(s, ("p_flyer000001",), replaces_id=first["id"])
    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE delivery_items SET renews_id = NULL"))
        await conn.execute(text("UPDATE delivery_items SET path = replace(path, '_v2', '_v1')"))
    third = await again(s, second["items"], 40)
    assert numbers(third["items"]) == {"flyer": "v2"}
    kept = ok(await s.owner.get(f"{s.base}/deliveries/{second['id']}"))
    assert numbers(kept["items"]) == {"flyer": "v1"}


async def test_an_intended_file_is_not_listed_and_a_design_that_moved_on_is_refused(people):
    s = await studio(people)
    await write(s, PAGES)
    old = await deliver(s)
    await write(s, {"p_flyer000001": NEW, "p_poster00001": NEW})
    flyer, poster, card = (i["id"] for i in old["items"])
    ok(
        await s.owner.put(
            f"{s.base}/deliveries/{old['id']}/items/{poster}/intended", json={"intended": True}
        ),
        204,
    )
    assert [i["item_id"] for i in (await outdated(s))["items"]] == [flyer]

    start = f"{s.base}/deliveries/reissue"
    [draft] = ok(await s.owner.post(start, json={"item_ids": [flyer]}), 201)
    # Only a file that was named can be renewed.
    assert (await renew(s, draft["id"], card)).status_code == 404
    r = await renew(s, draft["id"], flyer, revision=1)
    assert r.status_code == 409 and r.json()["error"]["code"] == "design_moved"
    first = ok(await renew(s, draft["id"], flyer), 201)
    again = ok(await renew(s, draft["id"], flyer, (8, 8, 8)), 201)
    record = ok(await s.owner.get(f"{s.base}/deliveries/{draft['id']}"))
    ids = [i["id"] for i in record["items"]]
    assert first["id"] not in ids and ids[0] == again["id"] and len(ids) == 3
    # The file can also be left out after all.
    ok(await s.owner.delete(f"{s.base}/deliveries/{draft['id']}/items/{again['id']}"), 204)
    left = ok(await s.owner.delete(f"{s.base}/deliveries/{draft['id']}/renewals/{flyer}"))
    assert left["missing"] == []
    ok(await s.owner.post(f"{s.base}/deliveries/{draft['id']}/ready"))


async def test_the_page_of_a_file_that_was_removed(people):
    s = await studio(people)
    await write(s, PAGES)
    old = await deliver(s)
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    del document["pages"]["p_flyer000001"]
    document["pageOrder"].remove("p_flyer000001")
    for part in ("root", "sect", "line"):
        del document["nodes"][node("p_flyer000001", part)]
    ok(await save(s.owner, s.project, document))
    [entry] = (await outdated(s))["items"]
    assert entry["changes"][0]["to_value"] is None and entry["remakable"] is False
    r = await s.owner.post(
        f"{s.base}/deliveries/reissue", json={"item_ids": [old["items"][0]["id"]]}
    )
    assert r.status_code == 409 and r.json()["error"]["code"] == "page_gone"


async def test_a_carried_file_keeps_its_approval_and_a_new_one_needs_its_own(people):
    s = await studio(people)
    await write(s, PAGES)

    async def approve() -> str:
        review = ok(
            await s.owner.post(
                f"{s.base}/reviews",
                json={"project_id": s.project["id"], "title": "P", "member_ids": [s.owner.id]},
            ),
            201,
        )["id"]
        decision = {"decision": "approved"}
        ok(await s.owner.post(f"{s.base}/reviews/{review}/decision", json=decision))
        return review

    review = await approve()
    delivery = ok(
        await s.owner.post(
            f"{s.base}/deliveries", json={"workspace_id": s.ws, "title": "Approved"}
        ),
        201,
    )["id"]
    for page in ("p_flyer000001", "p_card0000001"):
        fields = {"name": page, "review_id": review, "page_id": page, "export": "png"}
        ok(
            await s.owner.post(
                f"{s.base}/deliveries/{delivery}/items", files=file_part(png()), data=fields
            ),
            201,
        )
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json={}))
    await write(s, {"p_flyer000001": NEW})
    [entry] = (await outdated(s))["items"]
    [draft] = ok(
        await s.owner.post(f"{s.base}/deliveries/reissue", json={"item_ids": [entry["item_id"]]}),
        201,
    )
    ok(await renew(s, draft["id"], entry["item_id"]), 201)
    send = {"delivery_ids": [draft["id"]]}
    r = await s.owner.post(f"{s.base}/deliveries/send-together", json=send)
    # The unchanged file is what was approved; only the new one is not.
    [open_one] = r.json()["error"]["details"]["items"]
    assert "flyer" in open_one["path"] and open_one["delivery_id"] == draft["id"]
    await approve()
    ok(await renew(s, draft["id"], entry["item_id"]), 201)
    ok(await s.owner.post(f"{s.base}/deliveries/send-together", json=send))


async def test_everything_ever_delivered_can_be_searched(people):
    s = await studio(people)
    await write(s, PAGES)
    await deliver(s)
    ok(await s.owner.post(f"{s.base}/deliveries", json={"workspace_id": s.ws, "title": OLD}), 201)
    assert await found(s) == ["card", "flyer", "poster"]
    assert await found(s, q="030 123") == ["flyer", "poster"]
    assert await found(s, q="30%") == [] and await found(s, q="Print set") == sorted(
        ["card", "flyer", "poster"]
    )
    assert await found(s, q="030 123", recipient="cleo@") == ["flyer", "poster"]
    assert await found(s, q="030 123", recipient="nobody") == []
    assert await found(s, colour="#c91f1f") == ["card", "flyer", "poster"]
    assert await found(s, colour="0000ff") == []
    assert (await s.owner.get(f"{s.base}/deliveries/files?colour=red")).status_code == 422
    assert await found(s, client_id=s.client, since="2020-01-01") == ["card", "flyer", "poster"]
    assert await found(s, until="2020-01-01") == []
    page = ok(await s.owner.get(f"{s.base}/deliveries/files", params={"q": "123", "limit": 1}))
    [hit] = page["items"]
    assert hit["found"] == [{"kind": "text", "label": OLD}] and hit["state"] == "current"
    rest = ok(
        await s.owner.get(
            f"{s.base}/deliveries/files",
            params={"q": "123", "limit": 1, "cursor": page["next_cursor"]},
        )
    )
    assert rest["items"][0]["item_id"] != hit["item_id"] and rest["next_cursor"] is None


async def test_a_picture_and_a_font_are_found_in_what_was_delivered(people):
    s = await studio(people)
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    page = next(iter(document["pages"]))
    root = document["pages"][page]["rootId"]
    section = {
        "id": "n_section00001",
        "type": "section",
        "parentId": root,
        "children": ["n_picture00001"],
        "props": {},
        "style": {"base": {}},
    }
    picture = {**section, "id": "n_picture00001", "type": "image", "children": []}
    picture |= {"parentId": section["id"]}
    picture["props"] = {"assetId": "a_image0000001"}
    document["nodes"] |= {n["id"]: n for n in (section, picture)}
    document["nodes"][root]["children"] = [section["id"]]
    ok(await save(s.owner, s.project, document))
    await deliver(s, (page,))
    assert len(await found(s, picture=s.asset["sha256"])) == 1
    assert await found(s, picture="0" * 64) == []


async def test_nobody_else_finds_or_counts_or_renews_these_files(people):
    s = await studio(people)
    other = await studio(people, "other")
    await write(s, PAGES)
    sent = await deliver(s)
    await write(s, {"p_flyer000001": NEW})
    item = sent["items"][0]["id"]
    [draft] = ok(await s.owner.post(f"{s.base}/deliveries/reissue", json={"item_ids": [item]}), 201)

    assert await found(other, q="030 123") == [] and (await outdated(other))["total"] == 0
    assert await found(other, colour="#c81e1e") == []
    for who, base, status in (
        (other.owner, s.base, 404),
        (other.owner, other.base, 404),
        (s.guest, s.base, 403),
    ):
        calls = [
            who.post(f"{base}/deliveries/reissue", json={"item_ids": [item]}),
            who.post(f"{base}/deliveries/send-together", json={"delivery_ids": [draft["id"]]}),
            who.delete(f"{base}/deliveries/{draft['id']}/renewals/{item}"),
            who.get(f"{base}/deliveries/{sent['id']}/items/{item}/source?today=true"),
        ]
        if base == s.base:
            calls += [who.get(f"{base}/deliveries/files"), who.get(f"{base}/deliveries/outdated")]
        for call in calls:
            r = await call
            assert r.status_code == status, r.text

    # A member who may not see the workspace does not learn that anything was delivered from it.
    ok(await s.owner.patch(f"{s.base}/workspaces/{s.ws}", json={"restricted": True}))
    viewer = await join(s.owner, s.org, await people.make("viewer"), "viewer")
    assert await found(s, viewer) == [] and (await outdated(s, viewer))["total"] == 0


async def test_a_viewer_sees_the_list_but_cannot_start_a_new_version(people):
    s = await studio(people)
    await write(s, PAGES)
    sent = await deliver(s)
    await write(s, {"p_flyer000001": NEW})
    viewer = await join(s.owner, s.org, await people.make("viewer"), "viewer")
    [entry] = (await outdated(s, viewer))["items"]
    assert entry["remakable"] is False
    r = await viewer.post(
        f"{s.base}/deliveries/reissue", json={"item_ids": [sent["items"][0]["id"]]}
    )
    assert r.status_code == 403


async def test_several_deliveries_are_sent_together_or_not_at_all(people):
    s = await studio(people)
    await write(s, PAGES)
    first = await deliver(s, ("p_flyer000001",), title="A")
    second = await deliver(s, ("p_poster00001",), "bo@example.com", title="B")
    await write(s, {"p_flyer000001": NEW, "p_poster00001": NEW})
    ids = [i["item_id"] for i in (await outdated(s))["items"]]
    drafts = ok(await s.owner.post(f"{s.base}/deliveries/reissue", json={"item_ids": ids}), 201)
    assert {d["replaces_id"] for d in drafts} == {first["id"], second["id"]}
    body = {"delivery_ids": [d["id"] for d in drafts], "override_reason": "agreed"}
    ok(await renew(s, drafts[0]["id"], drafts[0]["missing"][0]["item_id"]), 201)
    r = await s.owner.post(f"{s.base}/deliveries/send-together", json=body)
    assert r.status_code == 409 and r.json()["error"]["code"] == "renewals_missing"
    for draft in drafts:
        state = ok(await s.owner.get(f"{s.base}/deliveries/{draft['id']}"))["status"]
        assert state == "draft"
    ok(await renew(s, drafts[1]["id"], drafts[1]["missing"][0]["item_id"]), 201)
    sent = ok(await s.owner.post(f"{s.base}/deliveries/send-together", json=body))
    people_told = sorted(link["recipient_email"] for d in sent for link in d["links"])
    assert people_told == ["bo@example.com", "cleo@example.com"]


async def test_a_comparison_is_kept_until_the_design_changes(people, monkeypatch):
    s = await studio(people)
    await write(s, PAGES)
    await deliver(s)
    asked = []
    real = delivery_search.contents_of
    monkeypatch.setattr(delivery_search, "contents_of", lambda d, p: asked.append(p) or real(d, p))
    await outdated(s)
    assert len(asked) == 3
    await outdated(s)
    await found(s, q="030")
    assert len(asked) == 3
    await write(s, {"p_flyer000001": NEW})
    assert (await outdated(s))["total"] == 1 and len(asked) == 6
    # Out of time, it says how much is left instead of leaving it out silently.
    await write(s, {"p_flyer000001": OLD})
    monkeypatch.setattr(delivery_search, "CHECK_SECONDS", 0)
    assert (await outdated(s))["unchecked"] == 1


async def test_a_project_elsewhere_is_not_compared(people):
    s = await studio(people)
    ws = await make_workspace(s.owner, s.org, "Second")
    await make_project(s.owner, s.org, ws)
    listed = await outdated(s, project_id=s.project["id"])
    assert listed == {"items": [], "total": 0, "unchecked": 0}


def test_colours_nobody_could_tell_apart():
    known = ["#FF0000", "#FE0101", "#F00", "#00FF00", "rgb(1,2,3)"]
    assert delivery_search.near_colours("#ff0000", known) == ("#FF0000", "#FE0101", "#F00")
    assert re.fullmatch("#.*", known[0])

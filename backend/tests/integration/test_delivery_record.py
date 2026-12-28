"""What was sent, whether it still matches, and old links that lead to the new version."""

from tests.integration.biz import file_part, ok, png, save
from tests.integration.prod import Studio, studio


async def set_name(s: Studio, text: str) -> None:
    project = ok(await s.owner.get(f"/projects/{s.project['id']}"))
    document = project["document"]
    root = next(iter(document["pages"].values()))["rootId"]
    document["nodes"][root]["children"] = ["n_price0000001"]
    document["nodes"]["n_price0000001"] = {
        "id": "n_price0000001",
        "type": "section",
        "parentId": root,
        "children": ["n_price0000002"],
        "props": {},
        "style": {"base": {}},
    }
    document["nodes"]["n_price0000002"] = {
        "id": "n_price0000002",
        "type": "text",
        "parentId": "n_price0000001",
        "children": [],
        "props": {"text": text},
        "style": {"base": {}},
    }
    ok(await save(s.owner, s.project, document))


async def send(s: Studio, old_links: bool | None = None, **extra) -> tuple[str, str, str]:
    """A sent delivery of the project's first page: (delivery, item, link token)."""
    body = {"workspace_id": s.ws, "title": "Poster", **extra}
    delivery = ok(await s.owner.post(f"{s.base}/deliveries", json=body), 201)["id"]
    page = next(iter(ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]["pages"]))
    item = ok(
        await s.owner.post(
            f"{s.base}/deliveries/{delivery}/items",
            files=file_part(png((1, 2, 3), (16, 9))),
            data={"name": "Hero", "project_id": s.project["id"], "page_id": page},
        ),
        201,
    )["id"]
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    sent = ok(
        await s.owner.post(
            f"{s.base}/deliveries/{delivery}/send",
            json={"recipients": [{"email": "cleo@example.com"}], "override_reason": "test"}
            | ({} if old_links is None else {"old_links": old_links}),
        )
    )
    return delivery, item, sent["links"][0]["token"]


async def detail(s: Studio, delivery: str) -> dict:
    return ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))


async def test_a_sent_file_says_when_the_design_moved_on(people):
    s = await studio(people)
    await set_name(s, "Price 9.90")
    delivery, item, _ = await send(s)
    assert (await detail(s, delivery))["items"][0]["state"] == "current"

    await set_name(s, "Price 11.90")
    [file] = (await detail(s, delivery))["items"]
    assert file["state"] == "changed" and file["intended"] is False
    assert file["changes"] == [
        {
            "kind": "text",
            "label": "Price 9.90",
            "from_value": "Price 9.90",
            "to_value": "Price 11.90",
        }
    ]

    url = f"{s.base}/deliveries/{delivery}/items/{item}/intended"
    ok(await s.owner.put(url, json={"intended": True}), 204)
    assert (await detail(s, delivery))["items"][0]["intended"] is True
    # Guests never see deliveries, and nobody outside the organisation learns they exist.
    assert (await s.guest.put(url, json={"intended": False})).status_code == 403
    stranger = await people.make("stranger")
    assert (await stranger.put(url, json={"intended": False})).status_code == 404

    await set_name(s, "Price 9.90")
    assert (await detail(s, delivery))["items"][0]["state"] == "current"


async def test_an_old_link_says_it_was_replaced_and_leads_to_the_new_version(people):
    s = await studio(people)
    await set_name(s, "First")
    old, _, old_token = await send(s)
    public = people.client()
    assert ok(await public.get(f"/share/{old_token}"))["delivery"]["replaced_at"] is None

    # A draft is not a newer version yet.
    ok(
        await s.owner.post(
            f"{s.base}/deliveries",
            json={"workspace_id": s.ws, "title": "Draft", "replaces_id": old},
        ),
        201,
    )
    assert ok(await public.get(f"/share/{old_token}"))["delivery"]["replaced_at"] is None

    await set_name(s, "Second")
    new, new_item, new_token = await send(s, title="Poster v2", replaces_id=old)
    newer = await detail(s, new)
    shown = ok(await public.get(f"/share/{old_token}"))["delivery"]
    assert shown["title"] == "Poster" and shown["replaced_at"] == newer["sent_at"]
    latest = ok(await public.get(f"/share/{old_token}?latest=true"))["delivery"]
    assert latest["title"] == "Poster v2" and latest["replaced_at"] is None
    assert [i["id"] for i in latest["items"]] == [new_item]
    got = await public.get(f"/share/{old_token}/items/{new_item}/download?latest=true")
    assert got.status_code == 200
    # Without asking for the newest, the link holds only what was sent with it.
    assert (await public.get(f"/share/{old_token}/items/{new_item}/download")).status_code == 404
    assert [e["kind"] for e in (await detail(s, new))["events"]][-1] == "downloaded"
    record = await detail(s, old)
    assert record["replaced_by"]["id"] == new
    assert record["items"][0]["state"] == "replaced"
    assert (await detail(s, new))["items"][0]["state"] == "current"

    # A revoked link shows nothing, not even that there is a newer version.
    [link] = ok(await s.owner.get(f"{s.base}/deliveries/{old}/links"))
    ok(await s.owner.delete(f"{s.base}/share-links/{link['id']}"), 204)
    for path in (
        "",
        "?latest=true",
        f"/items/{new_item}/download?latest=true",
        "/archive?latest=true",
    ):
        assert (await public.get(f"/share/{old_token}{path}")).status_code == 404
    assert (await public.get(f"/share/{new_token}")).status_code == 200


async def test_a_new_version_can_be_kept_from_the_old_links(people):
    s = await studio(people)
    public = people.client()
    old, old_item, old_token = await send(s)
    new, new_item, new_token = await send(s, old_links=False, title="v2", replaces_id=old)

    # The old link neither opens the new version nor tells that there is one.
    for query in ("", "?latest=true"):
        shown = ok(await public.get(f"/share/{old_token}{query}"))["delivery"]
        assert shown["title"] == "Poster" and shown["replaced_at"] is None
        assert [i["id"] for i in shown["items"]] == [old_item]
    got = await public.get(f"/share/{old_token}/items/{new_item}/download?latest=true")
    assert got.status_code == 404
    # The people who sent it still see that it was replaced.
    assert (await detail(s, old))["replaced_by"]["id"] == new

    # A third version opens from the links of the second, and still not from those of the first.
    _, third_item, _ = await send(s, title="v3", replaces_id=new)
    shown = ok(await public.get(f"/share/{new_token}?latest=true"))["delivery"]
    assert [i["id"] for i in shown["items"]] == [third_item]
    shown = ok(await public.get(f"/share/{old_token}?latest=true"))["delivery"]
    assert shown["title"] == "Poster" and shown["replaced_at"] is None


async def test_only_a_sent_delivery_of_the_same_workspace_can_be_replaced(people):
    s = await studio(people)
    other = await studio(people, "other")
    delivery, _, _ = await send(s)
    body = {"workspace_id": other.ws, "title": "x", "replaces_id": delivery}
    assert (await other.owner.post(f"{other.base}/deliveries", json=body)).status_code == 404
    draft = ok(
        await s.owner.post(f"{s.base}/deliveries", json={"workspace_id": s.ws, "title": "d"}), 201
    )["id"]
    body = {"workspace_id": s.ws, "title": "x", "replaces_id": draft}
    r = await s.owner.post(f"{s.base}/deliveries", json=body)
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_sent"

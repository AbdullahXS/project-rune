"""Licences in the record, finding a file by its hash, making files again, earlier comments."""

import hashlib
import io
import json
import zipfile

from tests.integration.biz import file_part, join, ok, png, run_jobs, save
from tests.integration.prod import Studio, make_review, studio

PICTURE = "a_image0000001"
CREDIT = {
    "author": "Ada Field",
    "license": "CC BY 4.0",
    "sourceUrl": "https://example.org/sea",
    "retrieved": "2026-03-12",
}


async def document(s: Studio) -> dict:
    return ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]


async def place(s: Studio, text: str = "Price 9.90", title: str = "Heading") -> dict:
    """The first page holds the studio's picture, credited, and two texts."""
    doc = await document(s)
    root = next(iter(doc["pages"].values()))["rootId"]
    doc["assets"][PICTURE]["credit"] = CREDIT
    doc["nodes"][root]["children"] = ["n_block0000001"]

    def node(ident, kind, parent, props, children=()):
        doc["nodes"][ident] = {
            "id": ident,
            "type": kind,
            "parentId": parent,
            "children": list(children),
            "props": props,
            "style": {"base": {}},
        }

    node(
        "n_block0000001", "section", root, {}, ["n_price0000001", "n_title0000001", "n_picture0001"]
    )
    node("n_price0000001", "text", "n_block0000001", {"text": text})
    node("n_title0000001", "text", "n_block0000001", {"text": title})
    node("n_picture0001", "image", "n_block0000001", {"assetId": PICTURE})
    ok(await save(s.owner, s.project, doc))
    return doc


async def draft(s: Studio, title: str = "Poster") -> str:
    body = {"workspace_id": s.ws, "title": title}
    return ok(await s.owner.post(f"{s.base}/deliveries", json=body), 201)["id"]


async def add(s: Studio, delivery: str, data: bytes, **fields) -> dict:
    url = f"{s.base}/deliveries/{delivery}/items"
    fields = {"name": "Hero", **{k: v for k, v in fields.items() if v is not None}}
    return ok(await s.owner.post(url, files=file_part(data), data=fields), 201)


async def send(s: Studio, delivery: str) -> dict:
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    body = {
        "recipients": [{"name": "Cleo", "email": "cleo@example.com"}],
        "override_reason": "test",
    }
    return ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json=body))


async def sent(s: Studio, data: bytes, title: str = "Poster") -> tuple[str, dict]:
    page = (await document(s))["pageOrder"][0]
    delivery = await draft(s, title)
    item = await add(s, delivery, data, project_id=s.project["id"], page_id=page, export="png")
    await send(s, delivery)
    return delivery, item


async def test_the_record_lists_what_a_file_is_made_of(people, app):
    s = await studio(people)
    await place(s)
    delivery = await draft(s)
    made = await add(s, delivery, png(), project_id=s.project["id"])
    uploaded = await add(s, delivery, png((5, 5, 5)), name="Loose")
    by_name = {m["name"]: m for m in made["materials"]}
    assert by_name["img"] == {
        "kind": "picture",
        "name": "img",
        "source": "https://example.org/sea",
        "author": "Ada Field",
        "licence": "CC BY 4.0",
        "date": "2026-03-12",
        "sha256": s.asset["sha256"],
        "origin": "upload",
    }
    assert any(m["kind"] == "font" and m["licence"] is None for m in made["materials"])
    assert uploaded["materials"] is None  # nothing recorded is not the same as nothing used

    await send(s, delivery)
    await run_jobs(app)
    detail = ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))
    first, second = detail["manifest"]["files"]
    assert first["materials"] == made["materials"] and second["materials"] is None
    archive = await s.owner.get(f"{s.base}/deliveries/{delivery}/archive")
    with zipfile.ZipFile(io.BytesIO(archive.content)) as bundle:
        text = bundle.read("manifest.txt").decode()
        assert json.loads(bundle.read("manifest.json"))["files"][0]["materials"]
    assert "picture: img; by Ada Field; licence: CC BY 4.0" in text
    assert "licence: unknown" in text and "made of: not recorded" in text
    assert "safe" not in text.lower() and "free" not in text.lower()


async def test_a_file_is_found_by_its_hash_only_by_those_who_may_see_it(people):
    s = await studio(people)
    other = await studio(people, "other")
    await place(s)
    data = png((9, 8, 7), (12, 12))
    sha = hashlib.sha256(data).hexdigest()
    url = f"{s.base}/deliveries/by-hash/{sha}"
    assert ok(await s.owner.get(url)) == []

    delivery, item = await sent(s, data)
    [found] = ok(await s.maker.get(url))
    assert found["delivery_id"] == delivery and found["item_id"] == item["id"]
    assert found["status"] == "sent" and found["state"] == "current" and found["newer"] is None
    assert found["recipients"] == [{"name": "Cleo", "email": "cleo@example.com"}]
    assert found["project_name"] == "Spring campaign" and found["revision"] >= 1
    assert found["review_round"] is None

    await place(s, "Price 11.90")
    assert ok(await s.owner.get(url))[0]["state"] == "changed"
    old = {"workspace_id": s.ws, "title": "Poster 2", "replaces_id": delivery}
    newer = ok(await s.owner.post(f"{s.base}/deliveries", json=old), 201)["id"]
    await add(s, newer, png((1, 1, 1)), project_id=s.project["id"])
    assert ok(await s.owner.get(url))[0]["newer"] is None  # a draft is not newer yet
    await send(s, newer)
    [found] = ok(await s.owner.get(url))
    assert found["state"] == "replaced" and found["newer"]["id"] == newer

    # Another organisation learns nothing, in its own or in this one.
    assert ok(await other.owner.get(f"{other.base}/deliveries/by-hash/{sha}")) == []
    assert (await other.owner.get(url)).status_code == 404
    assert (await s.guest.get(url)).status_code == 403
    # A member without the client's workspace sees no trace of its files.
    outsider = await join(s.owner, s.org, await people.make("outsider"), "creator", [])
    body = {"restricted": True}
    ok(await s.owner.patch(f"{s.base}/workspaces/{s.ws}", json=body))
    assert ok(await outsider.get(url)) == []
    assert (await s.owner.get(f"{s.base}/deliveries/by-hash/nothex")).status_code == 422


async def test_making_again_uses_the_stored_design_and_sends_nothing(people):
    s = await studio(people)
    other = await studio(people, "other")
    await place(s, "Price 9.90")
    delivery, item = await sent(s, png())
    assert ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))["items"][0]["remakable"]
    await place(s, "Price 11.90")

    url = f"{s.base}/deliveries/{delivery}/items/{item['id']}/source"
    source = ok(await s.maker.get(url))
    assert source["export"] == "png" and source["page_id"] and source["scale"] == 1
    assert source["document"]["nodes"]["n_price0000001"]["props"]["text"] == "Price 9.90"
    assert (await s.guest.get(url)).status_code == 403
    assert (await other.owner.get(url)).status_code == 404

    again = await draft(s, "Poster again")
    made = await add(s, again, png((3, 3, 3)), from_item_id=item["id"])
    assert made["approval_status"] == "not approved" and made["materials"]
    detail = ok(await s.owner.get(f"{s.base}/deliveries/{again}"))
    assert (
        detail["status"] == "draft" and detail["sent_at"] is None and detail["replaces_id"] is None
    )
    assert (
        detail["events"] == [] and ok(await s.owner.get(f"{s.base}/deliveries/{again}/links")) == []
    )
    await send(s, again)
    # It carries the old design: already out of date against today's.
    [file] = ok(await s.owner.get(f"{s.base}/deliveries/{again}"))["items"]
    assert file["state"] == "changed" and file["changes"][0]["from_value"] == "Price 9.90"

    # Neither another organisation nor another workspace can take a file of this one.
    theirs = await draft(other, "Theirs")
    r = await other.owner.post(
        f"{other.base}/deliveries/{theirs}/items",
        files=file_part(png()),
        data={"from_item_id": item["id"]},
    )
    assert r.status_code == 404
    elsewhere = ok(await s.owner.post(f"{s.base}/workspaces", json={"name": "Second"}), 201)["id"]
    second = ok(
        await s.owner.post(f"{s.base}/deliveries", json={"workspace_id": elsewhere, "title": "x"}),
        201,
    )["id"]
    r = await s.owner.post(
        f"{s.base}/deliveries/{second}/items",
        files=file_part(png()),
        data={"from_item_id": item["id"]},
    )
    assert r.status_code == 404


async def test_earlier_comments_say_whether_their_part_changed(people):
    s = await studio(people)
    other = await studio(people, "other")
    await place(s)
    page = (await document(s))["pageOrder"][0]
    first = await make_review(s, member_ids=[s.guest.id])

    async def comment(body: str, **where) -> None:
        url = f"{s.base}/reviews/{first['id']}/comments"
        ok(await s.owner.post(url, json={"body": body, **where}), 201)

    await comment("Raise the price", page_id=page, node_id="n_price0000001")
    await comment("Keep the heading", page_id=page, node_id="n_title0000001")
    await comment("The whole page", page_id=page)
    await comment("Nice work")
    await comment("Internal", page_id=page, node_id="n_title0000001", internal=True)

    await place(s, "Price 11.90")
    second = ok(await s.owner.post(f"{s.base}/reviews/{first['id']}/rounds", json={}), 201)
    url = f"{s.base}/reviews/{second['id']}/earlier-comments"
    states = {c["body"]: c["state"] for c in ok(await s.owner.get(url))}
    assert states == {
        "Raise the price": "changed",
        "Keep the heading": "unchanged",
        "The whole page": "changed",
        "Nice work": "unplaced",
        "Internal": "unchanged",
    }
    assert ok(await s.owner.get(f"{s.base}/reviews/{first['id']}/earlier-comments")) == []
    # A client guest never sees internal remarks; another organisation sees nothing.
    assert "Internal" not in {c["body"] for c in ok(await s.guest.get(url))}
    assert (await other.owner.get(url)).status_code == 404

    doc = await document(s)
    doc["nodes"]["n_block0000001"]["children"].remove("n_title0000001")
    del doc["nodes"]["n_title0000001"]
    ok(await save(s.owner, s.project, doc))
    third = ok(await s.owner.post(f"{s.base}/reviews/{second['id']}/rounds", json={}), 201)
    rows = ok(await s.owner.get(f"{s.base}/reviews/{third['id']}/earlier-comments"))
    assert {c["body"]: c["state"] for c in rows}["Keep the heading"] == "removed"
    assert {c["round"] for c in rows} == {1}

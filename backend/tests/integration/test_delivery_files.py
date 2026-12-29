"""Every kind of file in a delivery: bit for bit, with a preview, and what it was made from."""

import hashlib
import io
from datetime import UTC, datetime

import pytest
from PIL import Image
from sqlalchemy import text

from app.repositories import blob_gc
from tests.integration.biz import file_part, ok, png, save
from tests.integration.prod import make_delivery, studio
from tests.integration.test_film_review import COMPOSITION, FILM
from tests.integration.test_library_media import MP4, begin, send_parts
from tests.integration.test_record_more import add, document, draft

pytestmark = pytest.mark.integration

CLEO = {"name": "Cleo", "email": "cleo@example.com"}


def photo(size=(2400, 1600)) -> bytes:
    """With a comment and a place, as a camera writes them."""
    out = io.BytesIO()
    exif = Image.Exif()
    exif[0x010E] = "As the photographer sent it"
    Image.new("RGB", size, (120, 160, 90)).save(out, "JPEG", quality=97, exif=exif)
    return out.getvalue()


async def send(s, delivery: str, **link) -> str:
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    body = {"override_reason": "Agreed", "recipients": [CLEO], **link}
    sent = ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json=body))
    return f"/share/{sent['links'][0]['token']}"


async def film(s, delivery: str, **meta) -> dict:
    upload = ok(await begin(s, MP4), 201)
    await send_parts(s, upload, MP4)
    url = f"{s.base}/deliveries/{delivery}/items/from-upload"
    return ok(await s.owner.post(url, json={"upload_id": upload["id"], **meta}), 201)


async def test_a_final_file_arrives_exactly_as_it_was_sent(people):
    s = await studio(people)
    delivery, data = await draft(s), photo()
    item = await add(s, delivery, data)
    assert item["sha256"] == hashlib.sha256(data).hexdigest()
    assert (item["width"], item["height"], item["has_preview"]) == (2400, 1600, True)
    link = await send(s, delivery)
    public = people.client()
    r = await public.get(f"{link}/items/{item['id']}/download")
    assert r.content == data and r.headers["content-disposition"].startswith("attachment")
    # The preview is small and says nothing the picture itself does not.
    r = await public.get(f"{link}/items/{item['id']}/preview")
    assert r.headers["content-type"] == "image/webp"
    with Image.open(io.BytesIO(r.content)) as shown:
        assert shown.size == (1200, 800) and not shown.getexif()


async def test_a_picture_that_is_none_is_refused(people):
    s = await studio(people)
    url = f"{s.base}/deliveries/{await draft(s)}/items"
    r = await s.owner.post(url, files=file_part(png()[:40]), data={})
    assert r.status_code == 422


async def test_the_studio_draws_a_preview_of_what_the_server_cannot(people):
    s, other = await studio(people), await studio(people, "other")
    delivery = await draft(s)
    item = await film(s, delivery, name="Spot")
    assert item["format"] == "mp4" and not item["has_preview"]
    url = f"{s.base}/deliveries/{delivery}/items/{item['id']}/preview"
    assert (await s.owner.get(url)).status_code == 404

    async def put(who, data=None):
        return await who.put(url, files=file_part(data or png((1, 2, 3), (1600, 900))))

    assert (await put(s.owner, b"%PDF-1.7 no picture")).status_code == 422
    assert (await put(s.guest)).status_code in (403, 404)
    assert (await put(other.owner)).status_code == 404
    assert (await put(s.owner)).status_code == 204
    r = await s.owner.get(url)
    assert r.status_code == 200
    with Image.open(io.BytesIO(r.content)) as shown:
        assert shown.size == (1200, 675)
    assert (await other.owner.get(url)).status_code == 404

    link = await send(s, delivery)
    # What was sent stays as it was sent.
    assert (await put(s.owner)).status_code == 409
    public = people.client()
    [shared] = ok(await public.get(link))["delivery"]["items"]
    assert shared["has_preview"]
    assert (await public.get(f"{link}/items/{item['id']}/preview")).status_code == 200
    # A link shows the previews of its own delivery only.
    _, foreign = await make_delivery(other)
    assert (await public.get(f"{link}/items/{foreign['id']}/preview")).status_code == 404
    assert (await public.get(f"/share/none/items/{item['id']}/preview")).status_code == 404


async def test_a_view_only_link_shows_previews_but_no_files(people):
    s = await studio(people)
    delivery = await draft(s)
    item = await add(s, delivery, photo())
    await send(s, delivery)
    body = {"permissions": ["view"], "passcode": "correct horse"}
    made = ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/links", json=body), 201)
    link, public = f"/share/{made['token']}", people.client()
    assert (await public.get(f"{link}/items/{item['id']}/preview")).status_code == 401
    code = {"X-Share-Passcode": "correct horse"}
    r = await public.get(f"{link}/items/{item['id']}/preview", headers=code)
    assert r.status_code == 200
    r = await public.get(f"{link}/items/{item['id']}/download", headers=code)
    assert r.status_code == 403


async def test_a_preview_is_kept_as_long_as_its_file(people, app):
    s = await studio(people)
    item = await add(s, await draft(s), photo())
    async with app.state.engine.begin() as conn:
        preview = await conn.scalar(
            text("SELECT preview_blob_id FROM delivery_items WHERE id = :i"), {"i": item["id"]}
        )
        await conn.execute(text("UPDATE blobs SET touched_at = now() - interval '400 days'"))
    async with app.state.session_factory() as session:
        found = await blob_gc.candidates(session, datetime.now(UTC), None, 1000)
    assert preview is not None and preview not in found


async def test_a_film_goes_out_of_date_only_with_what_it_shows(people):
    s = await studio(people)
    doc = await document(s)
    page = doc["pageOrder"][0]

    doc["compositions"] = {FILM: COMPOSITION}
    ok(await save(s.owner, s.project, doc))
    delivery = await draft(s)
    made = {"project_id": s.project["id"], "composition_id": FILM, "export": "film"}
    item = await film(s, delivery, name="Spot", **made)
    slides = await add(
        s, delivery, png(), project_id=s.project["id"], page_ids=f"{page},p_gone", export="contact"
    )
    await send(s, delivery)
    url = f"{s.base}/deliveries/{delivery}"
    source = ok(await s.owner.get(f"{url}/items/{item['id']}/source"))
    assert (source["export"], source["composition_id"]) == ("film", FILM)
    source = ok(await s.owner.get(f"{url}/items/{slides['id']}/source"))
    assert (source["page_ids"], source["page_id"]) == ([page], None)

    doc = await document(s)
    doc["compositions"][FILM]["background"] = "#1a7f64"
    ok(await save(s.owner, s.project, doc))
    listed = ok(await s.owner.get(f"{s.base}/deliveries/outdated"))
    [late] = listed["items"]
    assert late["item_id"] == item["id"] and late["remakable"]
    assert late["changes"][0]["from_value"] == "#000000"
    # The film was removed: it is still out of date, but nothing can be made from it.
    doc = await document(s)
    doc["compositions"] = {}
    ok(await save(s.owner, s.project, doc))
    [late] = ok(await s.owner.get(f"{s.base}/deliveries/outdated"))["items"]
    assert late["item_id"] == item["id"] and not late["remakable"]

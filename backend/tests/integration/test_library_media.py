"""Films, sounds, models and templates in the library, previews, and files in pieces."""

import hashlib
import io
import json
import zipfile
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.services import media, periodic, upload_service
from app.storage import part_key
from tests.integration.biz import file_part, join, ok, png, run_jobs, upload_resource
from tests.integration.prod import make_delivery, studio

pytestmark = pytest.mark.integration

MP4 = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 100
WAV = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 50
GLB = b"glTF\x02\x00\x00\x00" + b"\x00" * 20
HDR = b"#?RADIANCE\n" + b"\x00" * 20
CUBE = b"TITLE x\nLUT_3D_SIZE 2\n0 0 0\n"


EXR = b"v/1\x01\x02\x00\x00\x00" + b"\x00" * 20


def packed(entries: dict[str, str | bytes], method=zipfile.ZIP_DEFLATED) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", method) as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    return out.getvalue()


def manifest(what: str) -> str:
    return json.dumps({"format": what, "version": 1})


def rune() -> bytes:
    return packed({"manifest.json": manifest("rune-package"), "document.json": "{}"})


def runelib() -> bytes:
    return packed({"manifest.json": manifest("rune-library"), "kits/a.json": "{}"})


async def begin(s, data: bytes, name="film.mp4", who=None, sha=None):
    return await (who or s.owner).post(
        f"{s.base}/uploads",
        json={"name": name, "bytes": len(data), "sha256": sha or hashlib.sha256(data).hexdigest()},
    )


async def send_parts(s, upload: dict, data: bytes, who=None) -> None:
    size = upload["part_bytes"]
    for n in reversed(range(upload["parts"])):  # in any order
        r = await (who or s.owner).client.put(
            f"{s.base}/uploads/{upload['id']}/parts/{n}",
            content=data[n * size : (n + 1) * size],
            headers={"X-Rune-CSRF": "1"},
        )
        ok(r)


@pytest.fixture
def small_parts(monkeypatch):
    monkeypatch.setattr(upload_service, "PART_BYTES", 40)


async def test_each_kind_is_known_by_its_bytes(people):
    s = await studio(people)
    other = await studio(people, "other")
    for data, name, kind in (
        (MP4, "a.mp4", "video"),
        (WAV, "a.wav", "audio"),
        (GLB, "a.glb", "model"),
        (HDR, "a.hdr", "light"),
        (b"#?RGBE\n" + b"\x00" * 20, "b.hdr", "light"),
        (EXR, "a.exr", "light"),
        (CUBE, "a.cube", "look"),
        (rune(), "a.rune", "template"),
        (runelib(), "a.runelib", "other"),
    ):
        r = await s.owner.post(
            f"{s.base}/resources", files=file_part(data, name), data={"seconds": "2.5"}
        )
        made = ok(r, 201)
        assert made["kind"] == kind and made["has_thumbnail"] is False
        assert made["seconds"] == (2.5 if kind in ("video", "audio") else None)
        listed = ok(await s.owner.get(f"{s.base}/resources?kind={kind}"))["items"]
        assert made["id"] in [i["id"] for i in listed]
        got = await s.owner.get(f"{s.base}/resources/{made['id']}/download")
        assert got.content == data and "attachment" in got.headers["content-disposition"]
        assert got.headers["x-content-type-options"] == "nosniff"
        # Neither the name nor what the browser says about it decides.
        r = await s.owner.post(
            f"{s.base}/resources", files=file_part(data + b"\n", "a.png", "image/png")
        )
        assert ok(r, 201)["kind"] == kind
        assert (await other.owner.get(f"{s.base}/resources/{made['id']}")).status_code == 404
        r = await other.owner.get(f"{s.base}/resources/{made['id']}/download")
        assert r.status_code == 404
    kit = await s.owner.post(
        f"{s.base}/resources", files=file_part(rune(), "b.rune"), data={"kind": "kit"}
    )
    assert ok(kit, 201)["kind"] == "kit"
    r = await s.owner.post(f"{s.base}/resources", files=file_part(png()), data={"kind": "kit"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "wrong_kind"
    # An archive that is not a project, and a program that says it is a film.
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr("x.txt", "x")
    for bad in (out.getvalue(), b"MZ\x90\x00" + b"\x00" * 50):
        r = await s.owner.post(f"{s.base}/resources", files=file_part(bad, "a.rune"))
        assert r.status_code == 415, r.text


FALSE = {
    "film.mp4": b"\x00\x00\x00\x18ftypavif" + b"\x00" * 9,
    "voice.wav": b"RIFF\x24\x00\x00\x00AVI " + b"\x00" * 50,
    "chair.glb": b"glTF\x01\x00\x00\x00" + b"\x00" * 20,
    "sky.hdr": b"#?PICTURE\n" + b"\x00" * 20,
    "sky.exr": b"v/2\x01" + b"\x00" * 20,
    "look.cube": b"There is a line called LUT_3D_SIZE in such a file\n",
    "own.runelib": packed({"manifest.json": manifest("something"), "document.json": "{}"}),
    "lost.runelib": packed({"kits/a.json": "{}"}),
    "poster.rune": packed({"document.json": "{}"}),
}


@pytest.mark.parametrize("name", FALSE)
async def test_a_false_file_with_the_right_name_is_refused(people, name):
    s = await studio(people)
    r = await s.owner.post(f"{s.base}/resources", files=file_part(FALSE[name], name))
    assert r.status_code in (415, 422), r.text
    assert r.json()["error"]["message"] and (
        r.json()["error"]["code"] in ("unsupported_type", "invalid_image")
    )
    left = ok(await s.owner.get(f"{s.base}/resources"))["items"]
    assert name not in [i["name"] for i in left]


async def test_an_archive_is_never_unpacked_and_never_trusted(people, app, monkeypatch):
    s = await studio(people)
    head = {"manifest.json": manifest("rune-library")}
    many = {**head, **{f"{n}": "" for n in range(media.MAX_ENTRIES + 1)}}
    long = {**head, **{f"{n}{'x' * 60_000}": "" for n in range(140)}}
    zeros = b"\x00" * (media.MIN_UNPACKED + 1)
    whole = packed(head)
    at = whole.index(b"PK\x01\x02")
    for bad in (
        packed({**head, "a.bin": zeros}),
        packed(many),
        packed(long),
        whole[:-30],
        whole[:at] + whole[at:].replace(b"\x08\x00", b"\x63\x00", 1),  # packed in an unknown way
    ):
        r = await s.owner.post(f"{s.base}/resources", files=file_part(bad, "a.runelib"))
        assert r.status_code in (415, 422), r.text
        assert r.json()["error"]["code"] in ("invalid_archive", "unsupported_type")
    # A manifest that is itself a bomb is not read to its end, whatever method packed it.
    for method in (zipfile.ZIP_DEFLATED, zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA):
        text = manifest("rune-library") + " " * 5_000_000
        r = await s.owner.post(
            f"{s.base}/resources", files=file_part(packed({"manifest.json": text}, method))
        )
        assert r.status_code == 415, r.text
    # A design holds pictures and films, not other files of Rune.
    r = await s.owner.post(f"/projects/{s.project['id']}/assets", files=file_part(rune(), "a.rune"))
    assert r.status_code == 415, r.text
    # Read from disk, an archive in pieces is judged in the same way.
    monkeypatch.setattr(app.state.settings, "max_upload_bytes", 100)
    own, false_one = runelib(), packed(many)  # each once: an archive holds the time it was made
    good = ok(await begin(s, own, "own.runelib"), 201)
    await send_parts(s, good, own)
    url = f"{s.base}/resources/from-upload"
    assert ok(await s.owner.post(url, json={"upload_id": good["id"]}), 201)["kind"] == "other"
    false = ok(await begin(s, false_one, "own.runelib"), 201)
    await send_parts(s, false, false_one)
    r = await s.owner.post(url, json={"upload_id": false["id"]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_archive"


async def test_a_preview_made_by_the_studio(people):
    s = await studio(people)
    other = await studio(people, "other")
    film = ok(await s.owner.post(f"{s.base}/resources", files=file_part(MP4, "a.mp4")), 201)
    url = f"{s.base}/resources/{film['id']}"
    assert (await s.owner.get(f"{url}/thumbnail")).status_code == 404
    assert ok(await s.owner.put(f"{url}/preview", files=file_part(png())))["has_thumbnail"]
    assert (await s.owner.get(f"{url}/thumbnail")).headers["content-type"] == "image/png"
    r = await s.owner.put(f"{url}/preview", files=file_part(WAV))
    assert r.status_code == 415
    for who, status in ((other.owner, 404), (s.guest, 404)):
        assert (await who.put(f"{url}/preview", files=file_part(png()))).status_code == status
        assert (await who.get(f"{url}/thumbnail")).status_code == status


async def test_a_film_in_pieces(people, app, small_parts):
    s = await studio(people)
    upload = ok(await begin(s, MP4), 201)
    assert upload["parts"] == 3 and upload["received"] == []
    use = {"upload_id": upload["id"], "tags": ["Summer"], "workspace_id": s.ws}
    r = await s.owner.post(f"{s.base}/resources/from-upload", json=use)
    assert r.status_code == 409 and r.json()["error"]["code"] == "upload_incomplete"
    short = await s.owner.client.put(
        f"{s.base}/uploads/{upload['id']}/parts/0", content=b"x", headers={"X-Rune-CSRF": "1"}
    )
    assert short.status_code == 422
    await send_parts(s, upload, MP4)
    assert ok(await s.owner.get(f"{s.base}/uploads/{upload['id']}"))["received"] == [0, 1, 2]
    made = ok(await s.owner.post(f"{s.base}/resources/from-upload", json=use), 201)
    assert made["name"] == "film.mp4" and made["kind"] == "video" and made["tags"] == ["summer"]
    got = await s.owner.get(f"{s.base}/resources/{made['id']}/download")
    assert got.content == MP4
    # It can be used once; the pieces are gone afterwards.
    assert (await s.owner.post(f"{s.base}/resources/from-upload", json=use)).status_code == 404
    await run_jobs(app)
    with pytest.raises(FileNotFoundError):
        await app.state.storage.get(part_key(__import__("uuid").UUID(upload["id"]), 0))

    # A player may ask for a part of the film.
    signed = ok(await s.owner.get(f"{s.base}/resources/{made['id']}/download-url"))["url"]
    public = people.client()
    part = await public.get(signed, headers={"Range": "bytes=4-7"})
    assert part.status_code == 206 and part.content == b"ftyp"
    assert part.headers["content-range"] == f"bytes 4-7/{len(MP4)}"
    assert (await public.get(signed, headers={"Range": "bytes=-3"})).content == MP4[-3:]
    assert (await public.get(signed, headers={"Range": "bytes=9999-"})).status_code == 416
    assert (await public.get(signed)).content == MP4


async def test_a_damaged_upload_is_refused(people, small_parts):
    s = await studio(people)
    upload = ok(await begin(s, MP4, sha="0" * 64), 201)
    await send_parts(s, upload, MP4)
    r = await s.owner.post(f"{s.base}/resources/from-upload", json={"upload_id": upload["id"]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "wrong_hash"


async def test_a_large_file_is_never_read_as_a_whole(people, app, small_parts, monkeypatch):
    s = await studio(people)
    monkeypatch.setattr(app.state.settings, "max_upload_bytes", 60)
    upload = ok(await begin(s, MP4), 201)
    await send_parts(s, upload, MP4)
    made = await s.owner.post(f"{s.base}/resources/from-upload", json={"upload_id": upload["id"]})
    assert ok(made, 201)["bytes"] == len(MP4)
    # A picture has to be looked at from end to end, so it may not be that large.
    big = png(size=(300, 300))
    upload = ok(await begin(s, big, "a.png"), 201)
    await send_parts(s, upload, big)
    r = await s.owner.post(f"{s.base}/resources/from-upload", json={"upload_id": upload["id"]})
    assert r.status_code == 413


async def test_an_upload_belongs_to_who_began_it(people, app, small_parts):
    s = await studio(people)
    other = await studio(people, "other")
    upload = ok(await begin(s, MP4), 201)
    await send_parts(s, upload, MP4)
    for who, base in ((s.maker, s.base), (other.owner, s.base), (other.owner, other.base)):
        url = f"{base}/uploads/{upload['id']}"
        assert (await who.get(url)).status_code == 404
        assert (await who.delete(url)).status_code == 404
        r = await who.post(f"{base}/resources/from-upload", json={"upload_id": upload["id"]})
        assert r.status_code == 404
        r = await who.client.put(f"{url}/parts/0", content=MP4[:40], headers={"X-Rune-CSRF": "1"})
        assert r.status_code == 404
    assert (await begin(s, MP4, who=other.owner)).status_code == 404
    viewer = await join(s.owner, s.org, await people.make("viewer"), "viewer")
    assert (await begin(s, MP4, who=viewer)).status_code == 403
    too_big = {"name": "x", "bytes": 3 * 1024**3, "sha256": "0" * 64}
    assert (await s.owner.post(f"{s.base}/uploads", json=too_big)).status_code == 413
    # Given up, or forgotten for two days: the pieces do not stay.
    await periodic.tick(
        app.state.settings, app.state.session_factory, datetime.now(UTC) + timedelta(hours=49)
    )
    assert (await s.owner.get(f"{s.base}/uploads/{upload['id']}")).status_code == 404
    async with app.state.engine.connect() as conn:
        assert (await conn.execute(text("SELECT count(*) FROM uploads"))).scalar() == 0


async def test_any_file_rune_makes_can_be_delivered(people, app, small_parts):
    s = await studio(people)
    delivery, _ = await make_delivery(s)
    for data, name, kind in (
        (MP4, "spot.mp4", "mp4"),
        (WAV, "voice.wav", "wav"),
        (b"II*\x00" + b"\x00" * 30, "print.tif", "tif"),
        (b"\x00\x00\x01\x00\x01\x00" + b"\x00" * 30, "favicon.ico", "ico"),
        (b"1\n00:00:01,000 --> 00:00:02,000\nHi\n", "words.srt", "srt"),
    ):
        upload = ok(await begin(s, data, name), 201)
        await send_parts(s, upload, data)
        item = ok(
            await s.owner.post(
                f"{s.base}/deliveries/{delivery}/items/from-upload",
                json={"upload_id": upload["id"], "name": name.partition(".")[0]},
            ),
            201,
        )
        assert item["format"] == kind and item["sha256"] == hashlib.sha256(data).hexdigest()
    r = await s.owner.post(
        f"{s.base}/deliveries/{delivery}/items", files=file_part(b"MZ\x90\x00" * 9, "a.exe")
    )
    assert r.status_code == 415
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json={"override_reason": "x"}))
    await run_jobs(app)
    archive = await s.owner.get(f"{s.base}/deliveries/{delivery}/archive")
    with zipfile.ZipFile(io.BytesIO(archive.content)) as found:
        [film] = [n for n in found.namelist() if n.endswith(".mp4")]
        assert found.read(film) == MP4 and found.testzip() is None


async def test_an_upload_never_lands_in_a_foreign_delivery(people, small_parts):
    s = await studio(people)
    other = await studio(people, "other")
    delivery, _ = await make_delivery(s)
    before = ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))["items"]
    upload = ok(await begin(other, MP4), 201)
    await send_parts(other, upload, MP4)
    for base in (s.base, other.base):
        r = await other.owner.post(
            f"{base}/deliveries/{delivery}/items/from-upload", json={"upload_id": upload["id"]}
        )
        assert r.status_code == 404, r.text
    assert ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))["items"] == before


async def test_a_preview_is_not_collected_as_rubbish(people, app):
    from app.services import blob_gc

    s = await studio(people)
    film = ok(await s.owner.post(f"{s.base}/resources", files=file_part(MP4, "a.mp4")), 201)
    url = f"{s.base}/resources/{film['id']}"
    ok(await s.owner.put(f"{url}/preview", files=file_part(png((3, 3, 3)))))
    later = datetime.now(UTC) + timedelta(days=9)
    await blob_gc.collect(
        app.state.storage, app.state.session_factory, timedelta(hours=72), now=later
    )
    assert (await s.owner.get(f"{url}/thumbnail")).status_code == 200
    assert (await upload_resource(s.owner, s.org))["has_thumbnail"]

"""Organisation projects, project assets, uploads and the resource library."""

import asyncio
import io

import pytest
from PIL import Image

from tests.integration.biz import (
    file_part,
    make_org,
    make_project,
    make_workspace,
    ok,
    png,
    save,
    upload_resource,
    with_image,
)

pytestmark = pytest.mark.integration

SVG = (
    b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><rect width="2" height="2"/></svg>'
)


async def _setup(people):
    ann = await people.make("ann")
    org = await make_org(ann)
    ws = await make_workspace(ann, org, "Main")
    return ann, org, ws


async def test_org_project_lifecycle(people):
    ann, org, ws = await _setup(people)
    project = await make_project(ann, org, ws)
    assert project["org_id"] == org and project["workspace_id"] == ws
    assert ok(await ann.get("/projects"))["items"] == []
    listed = ok(await ann.get(f"/orgs/{org}/projects?workspace_id={ws}&limit=1"))
    assert [p["id"] for p in listed["items"]] == [project["id"]]
    ok(await save(ann, project, project["document"]))
    stale = await ann.put(
        f"/projects/{project['id']}/document",
        json={"base_revision": 1, "document": project["document"]},
    )
    assert stale.status_code == 409
    snap = ok(await ann.post(f"/projects/{project['id']}/snapshots", json={}), 201)
    ok(await ann.get(f"/projects/{project['id']}/snapshots/{snap['id']}"))
    assert (await ann.delete(f"/projects/{project['id']}")).status_code == 204
    assert (await ann.get(f"/projects/{project['id']}")).status_code == 404
    verbs = [e["verb"] for e in ok(await ann.get(f"/orgs/{org}/activity"))["items"]]
    assert verbs[:2] == ["project.deleted", "project.created"]


async def test_project_assets_personal_and_move_into_workspace(people, app):
    ann, org, ws = await _setup(people)
    mine = ok(await ann.post("/projects", json={"name": "Mine"}), 201)
    url = f"/projects/{mine['id']}/assets"
    asset = ok(await ann.post(url, files=file_part(png(), "evil.exe", "text/html")), 201)
    assert asset["mime"] == "image/png" and (asset["width"], asset["height"]) == (8, 6)
    assert asset["key"] == f"users/{ann.id}/{asset['sha256']}"
    got = await ann.get(f"{url}/{asset['sha256']}")
    assert got.status_code == 200 and got.headers["content-type"] == "image/png"
    assert got.headers["x-content-type-options"] == "nosniff"
    assert got.headers["content-disposition"].startswith("inline")
    ok(await save(ann, mine, with_image(mine["document"], asset)))

    # Another personal project of the same user may reference the same bytes.
    other = ok(await ann.post("/projects", json={"name": "Other"}), 201)
    ok(await save(ann, other, with_image(other["document"], asset)))
    assert (await ann.get(f"/projects/{other['id']}/assets/{asset['sha256']}")).status_code == 200

    moved = ok(await ann.post(f"/projects/{mine['id']}/move", json={"workspace_id": ws}))
    assert moved["org_id"] == org and moved["workspace_id"] == ws
    assert (await ann.get(f"{url}/{asset['sha256']}")).content == got.content
    root = app.state.storage.root
    assert (root / "orgs" / org / asset["sha256"]).is_file()
    r = await ann.post(f"/projects/{mine['id']}/move", json={"workspace_id": ws})
    assert r.status_code == 409


async def test_svg_and_pdf_are_never_inline(people):
    ann, org, _ = await _setup(people)
    project = ok(await ann.post("/projects", json={"name": "p"}), 201)
    url = f"/projects/{project['id']}/assets"
    for data, mime in ((SVG, "image/svg+xml"), (b"%PDF-1.7\n%%EOF", "application/pdf")):
        asset = ok(await ann.post(url, files=file_part(data)), 201)
        assert asset["mime"] == mime
        r = await ann.get(f"{url}/{asset['sha256']}")
        assert r.headers["content-disposition"].startswith("attachment")
        assert r.headers["content-security-policy"] == "default-src 'none'; sandbox"
        made = await upload_resource(ann, org, data, name="doc")
        link = ok(await ann.get(f"/orgs/{org}/resources/{made['id']}/download-url"))["url"]
        anonymous = people.client()
        r = await anonymous.get(link)
        assert r.status_code == 200 and r.headers["content-disposition"].startswith("attachment")


@pytest.mark.parametrize(
    "data",
    [
        b"<html><script>alert(1)</script></html>",
        b"MZ\x90\x00 executable",
        b"\x89PNG\r\n\x1a\ntruncated",
        b"",
        b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        b'<!DOCTYPE svg [<!ENTITY a "b">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>',
    ],
    ids=["html", "exe", "broken-png", "empty", "svg-onload", "svg-script", "svg-doctype"],
)
async def test_hostile_uploads_are_refused(people, data):
    ann, org, _ = await _setup(people)
    r = await ann.post(f"/orgs/{org}/resources", files=file_part(data, "ok.png", "image/png"))
    assert r.status_code in (415, 422), r.text
    assert ok(await ann.get(f"/orgs/{org}/resources"))["items"] == []


async def test_upload_size_and_shape_limits(people, app):
    ann, org, _ = await _setup(people)
    app.state.settings.max_upload_bytes = 2000
    url = f"/orgs/{org}/resources"
    big = b"%PDF-" + b"0" * 200_000
    assert (await ann.post(url, files=file_part(big))).status_code == 413

    # Without Content-Length the cap applies while streaming.
    async def chunks():
        yield b'--x\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\n%PDF-'
        for _ in range(100):
            yield b"0" * 4096

    r = await ann.client.post(
        url,
        content=chunks(),
        headers={"X-Rune-CSRF": "1", "Content-Type": "multipart/form-data; boundary=x"},
    )
    assert r.status_code == 413, r.text
    assert (await ann.post(url, json={"file": "x"})).status_code == 415
    assert (await ann.post(url, files={"other": ("a", b"x")})).status_code == 422


async def test_images_are_re_encoded_without_metadata(people):
    ann, org, _ = await _setup(people)
    out = io.BytesIO()
    exif = Image.Exif()
    exif[0x010F] = "SecretCamera"
    exif[0x0112] = 6  # rotate 90 degrees
    Image.new("RGB", (40, 20), (1, 2, 3)).save(out, "JPEG", exif=exif.tobytes())
    made = await upload_resource(ann, org, out.getvalue() + b"<?php appended ?>")
    assert (made["width"], made["height"]) == (20, 40) and made["has_thumbnail"]
    data = (await ann.get(f"/orgs/{org}/resources/{made['id']}/download")).content
    assert b"SecretCamera" not in data and b"<?php" not in data
    thumb = await ann.get(f"/orgs/{org}/resources/{made['id']}/thumbnail")
    assert thumb.headers["content-type"] == "image/webp"


async def test_signed_urls_expire_and_cannot_be_altered(people, app):
    ann, org, _ = await _setup(people)
    made = await upload_resource(ann, org)
    url = ok(await ann.get(f"/orgs/{org}/resources/{made['id']}/download-url"))["url"]
    anonymous = people.client()
    assert (await anonymous.get(url)).status_code == 200
    for tampered in (
        url.replace("dl=0", "dl=1"),
        url.replace("image%2Fpng", "text%2Fhtml"),
        url[:-1] + ("0" if url[-1] != "0" else "1"),
        url.replace(org, org[::-1]),
    ):
        assert (await anonymous.get(tampered)).status_code == 404, tampered
    expired = await app.state.storage.signed_url(
        f"orgs/{org}/{made['sha256']}", mime="image/png", filename="a", attachment=False, ttl=-1
    )
    assert (await anonymous.get(expired)).status_code == 404


async def test_library_search_folders_collections(people):
    ann, org, ws = await _setup(people)
    base = f"/orgs/{org}/resources"
    logo = await upload_resource(ann, org, png((1, 0, 0)), name="Logo primary", tags="Brand, logo")
    photo = await upload_resource(
        ann, org, png((2, 0, 0)), name="Team photo", tags="brand", workspace_id=ws
    )
    vector = await upload_resource(ann, org, SVG, name="100% mark", description="logo lockup")
    assert logo["tags"] == ["brand", "logo"] and vector["kind"] == "vector"

    async def found(query):
        return {r["id"] for r in ok(await ann.get(f"{base}?{query}"))["items"]}

    assert await found("q=logo") == {logo["id"], vector["id"]}
    assert await found("q=100%25") == {vector["id"]}
    assert await found("q=%25") == {vector["id"]}  # wildcard is literal
    assert await found("tag=brand&tag=logo") == {logo["id"]}
    assert await found("kind=vector&q=mark") == {vector["id"]}
    assert await found(f"workspace_id={ws}") == {photo["id"]}
    page1 = ok(await ann.get(f"{base}?limit=2"))
    page2 = ok(await ann.get(f"{base}?limit=2&cursor={page1['next_cursor']}"))
    assert [r["id"] for r in page1["items"] + page2["items"]] == [
        vector["id"], photo["id"], logo["id"]
    ]  # fmt: skip
    assert page2["next_cursor"] is None

    folders = f"/orgs/{org}/folders"
    top = ok(await ann.post(folders, json={"name": "Top"}), 201)["id"]
    child = ok(await ann.post(folders, json={"name": "Child", "parent_id": top}), 201)["id"]
    for parent in (top, child):
        r = await ann.patch(f"{folders}/{top}", json={"parent_id": parent})
        assert r.status_code == 422 and r.json()["error"]["code"] == "folder_cycle"
    ok(await ann.patch(f"{base}/{logo['id']}", json={"folder_id": child}))
    assert await found(f"folder_id={child}") == {logo["id"]}
    r = await ann.patch(f"{base}/{photo['id']}", json={"folder_id": child})
    assert r.status_code == 422  # org-wide folder, workspace resource
    assert (await ann.delete(f"{folders}/{child}")).status_code == 409
    ok(await ann.patch(f"{base}/{logo['id']}", json={"folder_id": None}))
    assert (await ann.delete(f"{folders}/{child}")).status_code == 204

    collections = f"/orgs/{org}/collections"
    kit = ok(await ann.post(collections, json={"name": "Kit"}), 201)["id"]
    for _ in range(2):
        assert (await ann.put(f"{collections}/{kit}/items/{logo['id']}")).status_code == 204
    assert await found(f"collection_id={kit}") == {logo["id"]}
    assert (await ann.delete(f"{collections}/{kit}/items/{logo['id']}")).status_code == 204
    assert await found(f"collection_id={kit}") == set()
    r = await ann.patch(f"{base}/{logo['id']}", json={"source_url": "javascript:alert(1)"})
    assert r.status_code == 422


async def test_duplicates_usage_and_delete(people, app):
    ann, org, ws = await _setup(people)
    base = f"/orgs/{org}/resources"
    first = await upload_resource(ann, org, name="one")
    second = await upload_resource(ann, org, name="two")
    assert second["duplicate_of"] == [first["id"]] and first["sha256"] == second["sha256"]
    files = list((app.state.storage.root / "orgs" / org).iterdir())
    assert len(files) == 2  # one blob and its thumbnail
    groups = ok(await ann.get(f"{base}/duplicates"))
    assert [sorted(r["id"] for r in g["items"]) for g in groups] == [
        sorted([first["id"], second["id"]])
    ]
    project = await make_project(ann, org, ws)
    ok(await save(ann, project, with_image(project["document"], first)))
    assert [u["id"] for u in ok(await ann.get(f"{base}/{first['id']}/usage"))] == [project["id"]]
    assert (await ann.delete(f"{base}/{first['id']}")).status_code == 204
    assert (await ann.delete(f"{base}/{second['id']}")).status_code == 204
    assert (await ann.get(f"{base}/{first['id']}")).status_code == 404
    # Projects already using the file keep it.
    url = f"/projects/{project['id']}/assets/{first['sha256']}"
    assert (await ann.get(url)).status_code == 200
    empty = project["document"] | {"assets": {}}
    ok(await save(ann, project, empty))


async def test_concurrent_identical_uploads(people):
    ann, org, _ = await _setup(people)
    made = await asyncio.gather(*(upload_resource(ann, org) for _ in range(4)))
    assert len({m["sha256"] for m in made}) == 1 and len({m["id"] for m in made}) == 4

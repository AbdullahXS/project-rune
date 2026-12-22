import uuid

import pytest

from app.services.document_validation import default_document
from tests.integration.conftest import CSRF

pytestmark = pytest.mark.integration


async def _create(c, name="Site"):
    r = await c.post("/projects", json={"name": name, "kind": "website"}, headers=CSRF)
    assert r.status_code == 201, r.text
    return r.json()


async def test_create_get_list(user_a):
    p = await _create(user_a)
    assert p["revision"] == 1 and p["document"]["format"] == "rune"
    got = (await user_a.get(f"/projects/{p['id']}")).json()
    assert got["document"] == p["document"]
    page = (await user_a.get("/projects")).json()
    assert [i["id"] for i in page["items"]] == [p["id"]]
    assert "document" not in page["items"][0]


async def test_list_pagination_newest_first(user_a):
    ids = [(await _create(user_a, f"P{i}"))["id"] for i in range(5)]
    first = (await user_a.get("/projects?limit=2")).json()
    assert [i["id"] for i in first["items"]] == ids[::-1][:2] and first["next_cursor"]
    second = (await user_a.get(f"/projects?limit=2&cursor={first['next_cursor']}")).json()
    assert [i["id"] for i in second["items"]] == ids[::-1][2:4]
    third = (await user_a.get(f"/projects?limit=2&cursor={second['next_cursor']}")).json()
    assert [i["id"] for i in third["items"]] == ids[::-1][4:] and third["next_cursor"] is None
    bad = await user_a.get("/projects?cursor=!!!")
    assert bad.status_code == 400


async def test_create_with_invalid_document_422(user_a):
    doc = default_document("x")
    doc["format"] = "wrong"
    r = await user_a.post("/projects", json={"name": "x", "document": doc}, headers=CSRF)
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_document"


async def test_cookie_mutation_without_csrf_header_403(user_a):
    r = await user_a.post("/projects", json={"name": "x"})
    assert r.status_code == 403


async def test_ownership_returns_404(user_a, client_b):
    p = await _create(user_a)
    pid = p["id"]
    doc = p["document"]
    for r in [
        await client_b.get(f"/projects/{pid}"),
        await client_b.patch(f"/projects/{pid}", json={"name": "hax"}, headers=CSRF),
        await client_b.put(
            f"/projects/{pid}/document", json={"base_revision": 1, "document": doc}, headers=CSRF
        ),
        await client_b.delete(f"/projects/{pid}", headers=CSRF),
        await client_b.get(f"/projects/{pid}/snapshots"),
        await client_b.post(f"/projects/{pid}/snapshots", json={}, headers=CSRF),
    ]:
        assert r.status_code == 404, r.text
    assert (await client_b.get("/projects")).json()["items"] == []
    assert (await client_b.get(f"/projects/{uuid.uuid4()}")).status_code == 404
    assert (await user_a.get(f"/projects/{pid}")).status_code == 200


async def test_patch_name_and_folder(user_a):
    p = await _create(user_a)
    r = await user_a.patch(
        f"/projects/{p['id']}", json={"name": "New", "folder": "Acme"}, headers=CSRF
    )
    assert r.status_code == 200 and r.json()["name"] == "New" and r.json()["folder"] == "Acme"
    r = await user_a.patch(f"/projects/{p['id']}", json={"folder": None}, headers=CSRF)
    assert r.json()["folder"] is None
    assert (await user_a.patch(f"/projects/{p['id']}", json={}, headers=CSRF)).status_code == 422


async def test_put_document_revision_and_conflict(user_a):
    p = await _create(user_a)
    doc = p["document"]
    doc["meta"]["name"] = "Edited"
    ok = await user_a.put(
        f"/projects/{p['id']}/document", json={"base_revision": 1, "document": doc}, headers=CSRF
    )
    assert ok.status_code == 200 and ok.json()["revision"] == 2
    stale = await user_a.put(
        f"/projects/{p['id']}/document", json={"base_revision": 1, "document": doc}, headers=CSRF
    )
    assert stale.status_code == 409
    err = stale.json()["error"]
    assert err["code"] == "revision_conflict" and err["details"]["current_revision"] == 2
    got = (await user_a.get(f"/projects/{p['id']}")).json()
    assert got["revision"] == 2 and got["document"]["meta"]["name"] == "Edited"


async def test_put_invalid_and_oversized_document(user_a):
    p = await _create(user_a)
    bad = dict(p["document"], format="nope")
    r = await user_a.put(
        f"/projects/{p['id']}/document", json={"base_revision": 1, "document": bad}, headers=CSRF
    )
    assert r.status_code == 422
    big = dict(p["document"])
    big["meta"] = dict(big["meta"], name="x" * 300_000)
    r = await user_a.put(
        f"/projects/{p['id']}/document", json={"base_revision": 1, "document": big}, headers=CSRF
    )
    assert r.status_code == 413
    assert (await user_a.get(f"/projects/{p['id']}")).json()["revision"] == 1


async def test_snapshots(user_a):
    p = await _create(user_a)
    s = await user_a.post(
        f"/projects/{p['id']}/snapshots", json={"label": "v1", "reason": "manual"}, headers=CSRF
    )
    assert s.status_code == 201 and s.json()["revision"] == 1 and "document" not in s.json()
    bad = await user_a.post(
        f"/projects/{p['id']}/snapshots", json={"reason": "bogus"}, headers=CSRF
    )
    assert bad.status_code == 422
    lst = (await user_a.get(f"/projects/{p['id']}/snapshots")).json()
    assert [x["label"] for x in lst] == ["v1"]
    full = (await user_a.get(f"/projects/{p['id']}/snapshots/{s.json()['id']}")).json()
    assert full["document"] == p["document"]
    assert (await user_a.get(f"/projects/{p['id']}/snapshots/{uuid.uuid4()}")).status_code == 404


async def test_soft_delete(user_a, app):
    p = await _create(user_a)
    assert (await user_a.delete(f"/projects/{p['id']}", headers=CSRF)).status_code == 204
    assert (await user_a.get(f"/projects/{p['id']}")).status_code == 404
    assert (await user_a.get("/projects")).json()["items"] == []
    assert (await user_a.delete(f"/projects/{p['id']}", headers=CSRF)).status_code == 404
    from sqlalchemy import text

    async with app.state.engine.connect() as conn:
        n = await conn.scalar(text("SELECT count(*) FROM projects WHERE deleted_at IS NOT NULL"))
    assert n == 1


async def test_huge_content_length_rejected_early(user_a):
    p = await _create(user_a)
    r = await user_a.put(
        f"/projects/{p['id']}/document",
        content=b"{" + b" " * 300_000 + b"}",
        headers={**CSRF, "Content-Type": "application/json"},
    )
    assert r.status_code == 413


async def test_put_document_syncs_name_and_kind(user_a):
    p = await _create(user_a)
    doc = p["document"]
    doc["meta"]["name"] = "Renamed in doc"
    doc["meta"]["kind"] = "ui"
    r = await user_a.put(
        f"/projects/{p['id']}/document", json={"base_revision": 1, "document": doc}, headers=CSRF
    )
    assert r.status_code == 200
    got = (await user_a.get(f"/projects/{p['id']}")).json()
    assert got["name"] == "Renamed in doc" and got["kind"] == "ui"

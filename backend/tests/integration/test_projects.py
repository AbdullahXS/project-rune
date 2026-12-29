import copy
import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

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


async def test_no_connection_is_held_while_a_document_arrives(app, user_a):
    p = await _create(user_a)
    held: list[int] = []

    def slow(**body):
        data = json.dumps(body).encode()

        async def parts():
            yield data[:10]
            held.append(app.state.engine.pool.checkedout())
            yield data[10:]

        return parts()

    doc = p["document"]
    r = await user_a.put(
        f"/projects/{p['id']}/document", content=slow(base_revision=1, document=doc), headers=CSRF
    )
    assert (r.status_code, r.json()["revision"]) == (200, 2)
    r = await user_a.post("/projects", content=slow(name="Two", document=doc), headers=CSRF)
    assert r.status_code == 201
    assert held == [0, 0]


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


async def test_a_version_is_kept_while_saving(user_a, app):
    p = await _create(user_a)
    base = f"/projects/{p['id']}"

    async def save(revision: int, name: str):
        doc = copy.deepcopy(p["document"])
        doc["meta"]["name"] = name
        body = {"base_revision": revision, "document": doc}
        return await user_a.put(f"{base}/document", json=body, headers=CSRF)

    async def kept() -> list:
        return (await user_a.get(f"{base}/snapshots")).json()

    async def later(minutes: int) -> None:
        """As if that much time had gone by since everything so far."""
        gap = {"id": p["id"], "gap": timedelta(minutes=minutes)}
        async with app.state.engine.begin() as conn:
            for table, column, key in (
                ("projects", "created_at", "id"),
                ("projects", "updated_at", "id"),
                ("project_snapshots", "created_at", "project_id"),
            ):
                earlier = f"{column} = {column} - CAST(:gap AS interval)"
                await conn.execute(
                    text(f"UPDATE {table} SET {earlier} WHERE {key} = :id"),  # noqa: S608
                    gap,
                )

    assert (await save(1, "One")).status_code == 200
    assert await kept() == []
    await later(60)
    # Somebody comes back after an hour: what was left is kept, with the time it was left.
    assert (await save(2, "Two")).status_code == 200
    (version,) = await kept()
    assert (version["revision"], version["reason"], version["label"]) == (2, "auto", "")
    age = datetime.now(UTC) - datetime.fromisoformat(version["created_at"])
    assert timedelta(minutes=59) < age < timedelta(minutes=62)
    full = (await user_a.get(f"{base}/snapshots/{version['id']}")).json()
    assert full["document"]["meta"]["name"] == "One"
    # Sixty minutes after that version, "Two" is kept too; the next save right after is not.
    assert (await save(3, "Three")).status_code == 200
    assert [v["revision"] for v in await kept()] == [3, 2]
    assert (await save(4, "Four")).status_code == 200
    assert len(await kept()) == 2
    # A save that is refused leaves nothing behind.
    await later(60)
    assert (await save(1, "Old")).status_code == 409
    assert len(await kept()) == 2


async def test_versions_say_who_kept_them(user_a):
    p = await _create(user_a)
    r = await user_a.post(f"/projects/{p['id']}/snapshots", json={"label": "v1"}, headers=CSRF)
    assert r.status_code == 201
    me = (await user_a.get("/auth/me")).json()
    (version,) = (await user_a.get(f"/projects/{p['id']}/snapshots")).json()
    assert version["author"] == me["display_name"]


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


async def test_working_together_has_a_limit_of_its_own(user_a, client, db_settings):
    """Five people who edit one project make more requests than any other screen."""
    project = await _create(user_a)
    db_settings.rate_limit_default_per_minute = 1
    db_settings.rate_limit_projects_per_minute = 4
    codes = [(await user_a.get(f"/projects/{project['id']}")).status_code for _ in range(4)]
    assert codes[:3] == [200] * 3 and codes[-1] == 429  # making it counted as well
    # Whoever is not signed in gets no more than elsewhere.
    codes = [(await client.get(f"/projects/{project['id']}")).status_code for _ in range(2)]
    assert codes[-1] == 429 and 200 not in codes

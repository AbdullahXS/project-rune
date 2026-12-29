"""Take out, bring back, erase (B8)."""

import io
import json
import uuid
import zipfile
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.db.base import Base
from app.services import bin_service, blob_gc, periodic, takeout_service
from tests.integration.biz import (
    PASSWORD,
    file_part,
    make_project,
    ok,
    png,
    run_jobs,
    save,
    upload_resource,
    with_image,
)
from tests.integration.prod import make_delivery, make_review, studio

pytestmark = pytest.mark.integration


def ref(kind: str, row: dict) -> dict:
    return {"kind": kind, "id": row["id"]}


async def erase_after(app, days: int) -> dict:
    return await bin_service.erase_due(
        app.state.settings,
        app.state.storage,
        app.state.session_factory,
        datetime.now(UTC) + timedelta(days=days),
    )


async def count(app, table: str, where: str = "true", **values) -> int:
    async with app.state.engine.connect() as conn:
        return await conn.scalar(
            text(f"SELECT count(*) FROM {table} WHERE {where}"),  # noqa: S608
            values,
        )


async def test_deleted_things_come_back(people):
    s = await studio(people)
    other = await studio(people, "other")
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    assert (await s.owner.delete(f"{s.base}/resources/{s.asset['id']}")).status_code == 204
    found = ok(await s.maker.get(f"/deleted?org_id={s.org}"))
    assert found["days"] == 30
    for item in found["items"]:
        kept = datetime.fromisoformat(item["erase_on"]) - datetime.fromisoformat(item["deleted_at"])
        assert kept == timedelta(days=30)
    assert [(i["kind"], i["name"]) for i in found["items"]] == [
        ("resource", s.asset["name"]), ("project", "Spring campaign")
    ]  # fmt: skip
    # A guest and another organisation neither see nor touch them.
    assert ok(await s.guest.get(f"/deleted?org_id={s.org}"))["items"] == []
    assert (await other.owner.get(f"/deleted?org_id={s.org}")).status_code == 404
    assert ok(await other.owner.get(f"/deleted?org_id={other.org}"))["items"] == []
    for what in (ref("project", s.project), ref("resource", s.asset)):
        for who, status in ((other.owner, 404), (s.guest, 403), (s.maker, 204)):
            r = await who.post("/deleted/restore", json=what)
            assert r.status_code == status, (what, who.email, r.text)
    ok(await s.guest.get(f"/projects/{s.project['id']}"))
    ok(await s.owner.get(f"{s.base}/resources/{s.asset['id']}"))
    assert (
        await s.owner.post("/deleted/restore", json=ref("project", s.project))
    ).status_code == 404


async def test_only_a_manager_there_may_erase(people, app):
    """Below manager: 403. From another organisation: the same 404 as for something that never
    was."""
    s = await studio(people)
    other = await studio(people, "z")
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    assert (await s.owner.delete(f"{s.base}/resources/{s.asset['id']}")).status_code == 204
    for kind, row in (("project", s.project), ("resource", s.asset)):
        for who in (s.guest, s.maker):
            r = await who.post("/deleted/erase", json=ref(kind, row))
            assert r.status_code == 403, (kind, who.email, r.text)
        never = {"kind": kind, "id": str(uuid.uuid4())}
        for path in ("erase", "restore"):
            real = await other.owner.post(f"/deleted/{path}", json=ref(kind, row))
            unknown = await other.owner.post(f"/deleted/{path}", json=never)
            assert real.status_code == unknown.status_code == 404
            assert real.json()["error"]["message"] == unknown.json()["error"]["message"]
    assert len(ok(await s.owner.get(f"/deleted?org_id={s.org}"))["items"]) == 2


async def test_the_client_keeps_what_was_delivered_when_the_design_is_erased(people, app):
    s = await studio(people)
    delivery, item = await make_delivery(s)
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    body = {"recipients": [{"email": "cleo@example.com"}], "override_reason": "agreed"}
    sent = ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json=body))
    link, public = f"/share/{sent['links'][0]['token']}", people.client()
    before = ok(await public.get(link))
    file = f"{link}/items/{item['id']}/download"
    picture = (await public.get(file)).content
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    r = await s.owner.post("/deleted/erase", json=ref("project", s.project))
    assert r.status_code == 204
    assert await count(app, "projects", "id = :i", i=s.project["id"]) == 0
    await _files_left(app, s.org)
    after = ok(await public.get(link))
    assert after["delivery"]["items"] == before["delivery"]["items"]
    assert (await public.get(file)).content == picture and picture


async def test_an_owner_is_told_how_many_client_links_stop(people):
    s = await studio(people)
    other = await studio(people, "z")
    delivery, _ = await make_delivery(s)
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    body = {
        "recipients": [{"email": "cleo@example.com"}, {"email": "sam@example.com"}],
        "override_reason": "agreed",
    }
    sent = ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json=body))
    where = f"{s.base}/client-links"
    assert ok(await s.owner.get(where)) == {"working": 2}
    for who, status in ((s.maker, 403), (s.guest, 403), (other.owner, 404)):
        assert (await who.get(where)).status_code == status
    assert ok(await other.owner.get(f"{other.base}/client-links")) == {"working": 0}
    links = f"{s.base}/share-links"
    revoked = await s.owner.delete(f"{links}/{sent['links'][0]['link_id']}")
    assert revoked.status_code == 204, revoked.text
    assert ok(await s.owner.get(where)) == {"working": 1}
    assert (await s.owner.delete(s.base)).status_code == 204
    [gone] = ok(await s.owner.get("/deleted/organisations"))
    assert gone["client_links"] == 1
    link = f"/share/{sent['links'][1]['token']}"
    assert (await people.client().get(link)).status_code == 404


async def test_whoever_deletes_a_project_is_told_about_its_review_links(people):
    s = await studio(people)
    other = await studio(people, "z")
    where = f"/projects/{s.project['id']}/client-links"
    assert ok(await s.owner.get(where)) == {"working": 0}
    cleo = {"name": "Cleo", "email": "cleo@example.com"}
    review = await make_review(s, external=[cleo])
    link, public = f"/share/{review['links'][0]['token']}", people.client()
    delivery, _ = await make_delivery(s)
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    body = {"recipients": [{"email": cleo["email"]}], "override_reason": "agreed"}
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json=body))
    assert ok(await s.maker.get(where)) == {"working": 1}
    assert (await s.guest.get(where)).status_code == 403
    assert (await other.owner.get(where)).status_code == 404
    mine = ok(await s.owner.post("/projects", json={"name": "Private"}), 201)
    assert ok(await s.owner.get(f"/projects/{mine['id']}/client-links")) == {"working": 0}
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    assert (await public.get(link)).status_code == 404


async def test_a_personal_project_belongs_to_one_person(people):
    ann, bob = await people.make("ann"), await people.make("bob")
    mine = ok(await ann.post("/projects", json={"name": "Private"}), 201)
    assert (await ann.delete(f"/projects/{mine['id']}")).status_code == 204
    assert [i["name"] for i in ok(await ann.get("/deleted"))["items"]] == ["Private"]
    assert ok(await bob.get("/deleted"))["items"] == []
    for path in ("restore", "erase"):
        assert (await bob.post(f"/deleted/{path}", json=ref("project", mine))).status_code == 404
    assert (await ann.post("/deleted/erase", json=ref("project", mine))).status_code == 204
    assert ok(await ann.get("/deleted"))["items"] == []
    assert (await ann.post("/deleted/restore", json=ref("project", mine))).status_code == 404


async def test_after_thirty_days_it_is_really_gone(people, app):
    s = await studio(people)
    kept = await make_project(s.owner, s.org, s.ws, "Still here")
    review = await make_review(s)
    delivery, item = await make_delivery(s, review["id"])
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json={"override_reason": "x"}))
    await run_jobs(app)
    ok(await s.owner.post(f"/projects/{s.project['id']}/snapshots", json={}), 201)
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    assert (await s.owner.delete(f"{s.base}/resources/{s.asset['id']}")).status_code == 204
    assert await erase_after(app, 29) == {"organisations": 0, "projects": 0, "resources": 0}
    assert await erase_after(app, 31) == {"organisations": 0, "projects": 1, "resources": 1}
    pid = s.project["id"]
    assert await count(app, "projects", "id = :i", i=pid) == 0
    assert await count(app, "project_snapshots", "project_id = :i", i=pid) == 0
    assert await count(app, "reviews", "org_id = :o", o=s.org) == 0
    ok(await s.owner.get(f"/projects/{kept['id']}"))
    # What the client has stays on record, with its file.
    detail = ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))
    assert detail["items"][0]["id"] == item["id"]
    r = await s.owner.get(f"{s.base}/deliveries/{delivery}/items/{item['id']}/download")
    assert r.status_code == 200
    # The picture of the project is no longer named by anything, so its file goes as well.
    async with app.state.engine.connect() as conn:
        key = await conn.scalar(
            text("SELECT storage_key FROM blobs WHERE sha256 = :s"), {"s": s.asset["sha256"]}
        )
    await blob_gc.collect(
        app.state.storage,
        app.state.session_factory,
        timedelta(hours=72),
        now=datetime.now(UTC) + timedelta(days=9),
    )
    with pytest.raises(FileNotFoundError):
        await app.state.storage.get(key)


async def test_day_29_and_a_new_start(people, app):
    """Brought back on day 29, it is not erased on day 31; deleted again, it gets 30 new days."""
    s = await studio(people)
    where = f"/projects/{s.project['id']}"
    assert (await s.owner.delete(where)).status_code == 204
    assert (await erase_after(app, 29))["projects"] == 0
    r = await s.owner.post("/deleted/restore", json=ref("project", s.project))
    assert r.status_code == 204
    assert (await erase_after(app, 31))["projects"] == 0
    ok(await s.owner.get(where))
    assert await count(app, "projects", "erase_after IS NOT NULL") == 0


async def test_only_the_day_on_the_row_counts(people, app, monkeypatch):
    s = await studio(people)
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    async with app.state.engine.begin() as conn:
        await conn.execute(text("UPDATE projects SET erase_after = NULL"))
    assert (await erase_after(app, 4000))["projects"] == 0
    # Switched off: nothing gets a day, and what has one stays.
    assert (await s.owner.delete(f"{s.base}/resources/{s.asset['id']}")).status_code == 204
    monkeypatch.setattr(app.state.settings, "deleted_keep_days", 0)
    second = await make_project(s.owner, s.org, s.ws, "Second")
    assert (await s.owner.delete(f"/projects/{second['id']}")).status_code == 204
    assert await count(app, "projects", "erase_after IS NOT NULL") == 0
    assert await erase_after(app, 4000) == {"organisations": 0, "projects": 0, "resources": 0}
    async with app.state.session_factory() as session, session.begin():
        await bin_service.schedule(app.state.settings, session, datetime.now(UTC))
    assert await count(app, "jobs_queue", "kind = 'deleted.erase'") == 0
    found = ok(await s.owner.get(f"/deleted?org_id={s.org}"))
    assert found["days"] == 0 and [i["erase_on"] for i in found["items"]] == [None] * 3
    assert ok(await s.owner.get("/capabilities"))["deleted_keep_days"] == 0


async def test_more_than_one_batch(people, app, monkeypatch):
    s = await studio(people)
    monkeypatch.setattr(bin_service, "BATCH", 2)
    for n in range(5):
        made = await make_project(s.owner, s.org, s.ws, f"P{n}")
        assert (await s.owner.delete(f"/projects/{made['id']}")).status_code == 204
    assert (await erase_after(app, 31))["projects"] == 5
    kinds = ok(await s.owner.get(f"{s.base}/security-log?kind=project.erased"))["items"]
    assert len(kinds) == 5 and all(k["actor_id"] is None for k in kinds)


async def _files_left(app, org: str) -> set[str]:
    await blob_gc.collect(
        app.state.storage,
        app.state.session_factory,
        timedelta(hours=72),
        now=datetime.now(UTC) + timedelta(days=60),
    )
    async with app.state.engine.connect() as conn:
        rows = await conn.execute(
            text("SELECT sha256, storage_key FROM blobs WHERE org_id = :o"), {"o": org}
        )
        found = {r.sha256: r.storage_key for r in rows}
    for key in found.values():
        assert await app.state.storage.get(key)
    return set(found)


async def test_files_named_by_something_else_stay(people, app):
    """The picture of an erased project: gone if nothing names it, kept by each of: a library
    item, another project, a delivery, a published version, a template."""
    s = await studio(people)
    org = s.org

    async def project_with(colour) -> tuple[dict, dict]:
        picture = await upload_resource(s.owner, org, png(colour), workspace_id=s.ws)
        project = await make_project(s.owner, org, s.ws, f"P{colour[0]}")
        ok(await save(s.owner, project, with_image(project["document"], picture)))
        return project, picture

    made = {n: await project_with((n, 1, 1)) for n in (21, 22, 23, 24, 25, 26)}
    alone, library, project, delivery, published, template = made.values()
    # Another project uses the picture of the third.
    second = await make_project(s.owner, org, s.ws, "Second")
    ok(await save(s.owner, second, with_image(second["document"], project[1])))
    # The fourth was delivered as it is.
    sent = ok(
        await s.owner.post(f"{s.base}/deliveries", json={"workspace_id": s.ws, "title": "D"}), 201
    )
    raw = (await s.owner.get(f"{s.base}/resources/{delivery[1]['id']}/download")).content
    item = await s.owner.post(
        f"{s.base}/deliveries/{sent['id']}/items", files=file_part(raw), data={"name": "x"}
    )
    ok(item, 201)
    async with app.state.engine.begin() as conn:
        # A published version of the project that stays shows the fifth.
        site, version = uuid.uuid4(), uuid.uuid4()
        await conn.execute(
            text(
                "INSERT INTO publications (id, org_id, project_id, name) "
                "VALUES (:i, :o, :p, 'site')"
            ),
            {"i": site, "o": org, "p": second["id"]},
        )
        await conn.execute(
            text(
                "INSERT INTO publication_versions (id, org_id, publication_id, number, home, bytes)"
                " VALUES (:i, :o, :s, 1, 'index.html', 1)"
            ),
            {"i": version, "o": org, "s": site},
        )
        await conn.execute(
            text(
                "INSERT INTO published_files (id, org_id, version_id, path, blob_id) "
                "SELECT :i, :o, :v, 'a.png', id FROM blobs WHERE org_id = :o AND sha256 = :s"
            ),
            {"i": uuid.uuid4(), "o": org, "v": version, "s": published[1]["sha256"]},
        )
    # A template made from the sixth is a file of its own.
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as archive:
        archive.writestr("manifest.json", '{"format": "rune-package", "version": 1}')
        archive.writestr("document.json", "{}")
    saved = await s.owner.post(
        f"{s.base}/resources", files=file_part(packed.getvalue(), "t.rune"), data={"name": "T"}
    )
    saved = ok(saved, 201)
    assert saved["kind"] == "template"

    for gone, picture in made.values():
        assert (await s.owner.delete(f"/projects/{gone['id']}")).status_code == 204
        if picture is not library[1]:
            where = f"{s.base}/resources/{picture['id']}"
            assert (await s.owner.delete(where)).status_code == 204
    assert await erase_after(app, 31) == {"organisations": 0, "projects": 6, "resources": 5}
    left = await _files_left(app, org)
    assert alone[1]["sha256"] not in left and template[1]["sha256"] not in left
    for kept in (library, project, delivery, published):
        assert kept[1]["sha256"] in left, kept[0]["name"]
    assert saved["sha256"] in left
    r = await s.owner.get(f"/projects/{second['id']}/assets/{project[1]['sha256']}")
    assert r.status_code == 200


async def test_erasing_at_once_takes_a_manager(people, app):
    s = await studio(people)
    ok(await s.owner.post(f"{s.base}/deliveries", json={"workspace_id": s.ws, "title": "D"}), 201)
    assert (await s.owner.post("/deleted/erase", json=ref("project", s.project))).status_code == 404
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    assert (await s.maker.post("/deleted/erase", json=ref("project", s.project))).status_code == 403
    assert (await s.owner.post("/deleted/erase", json=ref("project", s.project))).status_code == 204
    assert await count(app, "projects", "id = :i", i=s.project["id"]) == 0
    log = ok(await s.owner.get(f"{s.base}/security-log"))["items"]
    assert (log[0]["kind"], log[0]["object_id"]) == ("project.erased", s.project["id"])


async def test_an_organisation_comes_back_or_goes_with_its_files(people, app):
    s = await studio(people)
    other = await studio(people, "other", (9, 9, 9))
    await make_review(s)
    delivery, _ = await make_delivery(s)
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json={"override_reason": "x"}))
    await run_jobs(app)
    where = f"/deleted/organisations/{s.org}"
    assert (await s.owner.delete(s.base)).status_code == 204
    assert (await s.owner.get(s.base)).status_code == 404
    [entry] = ok(await s.owner.get("/deleted/organisations"))
    assert entry["id"] == s.org and entry["name"] == "acme"
    for who in (s.maker, other.owner):
        assert ok(await who.get("/deleted/organisations")) == []
        assert (await who.post(f"{where}/restore")).status_code == 404
        r = await who.post(f"{where}/erase", json={"password": PASSWORD})
        assert r.status_code == 404
    assert (await s.owner.post(f"{where}/restore")).status_code == 204
    ok(await s.owner.get(s.base))

    async with app.state.engine.connect() as conn:
        rows = await conn.execute(text("SELECT org_id::text, storage_key, thumb_key FROM blobs"))
        keys = [(r[0], k) for r in rows for k in r[1:] if k]
    assert (await s.owner.post(f"{where}/erase", json={"password": PASSWORD})).status_code == 404
    assert (await s.owner.delete(s.base)).status_code == 204
    r = await s.owner.post(f"{where}/erase", json={"password": "not this one"})
    assert r.status_code == 403
    assert (await s.owner.post(f"{where}/erase", json={"password": PASSWORD})).status_code == 202
    await run_jobs(app)
    for name, table in Base.metadata.tables.items():
        if "org_id" in table.c:
            assert await count(app, name, "org_id = :o", o=s.org) == 0, name
    for org, key in keys:
        if org == s.org:
            with pytest.raises(FileNotFoundError):
                await app.state.storage.get(key)
        else:
            assert await app.state.storage.get(key)
    ok(await other.owner.get(f"/projects/{other.project['id']}"))


async def take(s, app) -> zipfile.ZipFile:
    asked = ok(await s.owner.post(f"{s.base}/takeouts"), 202)
    assert asked["status"] == "waiting"
    assert (await s.owner.post(f"{s.base}/takeouts")).status_code == 409
    url = f"{s.base}/takeouts/{asked['id']}/file"
    assert (await s.owner.get(url)).status_code == 409
    await run_jobs(app)
    [row] = ok(await s.owner.get(f"{s.base}/takeouts"))
    assert row["status"] == "ready"
    r = await s.owner.get(url)
    assert r.status_code == 200 and len(r.content) == row["bytes"]
    return zipfile.ZipFile(io.BytesIO(r.content))


async def test_take_out_everything(people, app):
    s = await studio(people)
    other = await studio(people, "other")
    await make_review(s)
    await make_delivery(s)
    ok(
        await s.owner.post(f"{s.base}/api-keys", json={"name": "k", "scopes": ["projects:read"]}),
        201,
    )
    archive = await take(s, app)
    assert archive.testzip() is None
    names = archive.namelist()
    assert "README.txt" in names
    # A project is a file Rune opens: the picture lies in it, uncompressed.
    with zipfile.ZipFile(io.BytesIO(archive.read("projects/acme ws/Spring campaign.rune"))) as rune:
        assert json.loads(rune.read("manifest.json")) == {"format": "rune-package", "version": 1}
        assert json.loads(rune.read("document.json"))["meta"]["name"]
        inside = rune.getinfo(f"assets/{s.asset['sha256']}")
        assert inside.compress_type == zipfile.ZIP_STORED
    assert any(n.startswith("library/") for n in names)
    assert any(n.startswith("deliveries/") and "Final files" in n for n in names)
    people_ = json.loads(archive.read("data/people.json"))
    assert {p["email"] for p in people_} == {s.owner.email, s.maker.email, s.guest.email}
    whole = b"".join(archive.read(n) for n in names if n.startswith("data/"))
    assert other.org.encode() not in whole and other.owner.email.encode() not in whole
    for word in (b"token_hash", b"passcode_hash", b"password_hash", b'"secret'):
        assert word not in whole

    # Owners only, their own only.
    [row] = ok(await s.owner.get(f"{s.base}/takeouts"))
    url = f"{s.base}/takeouts/{row['id']}"
    for who, status in ((s.maker, 403), (s.guest, 403), (other.owner, 404)):
        assert (await who.get(f"{s.base}/takeouts")).status_code == status
        assert (await who.post(f"{s.base}/takeouts")).status_code == status
        assert (await who.get(f"{url}/file")).status_code == status
        assert (await who.delete(url)).status_code == status
    r = await other.owner.get(f"{other.base}/takeouts/{row['id']}/file")
    assert r.status_code == 404
    # The archive does not lie around.
    await periodic.tick(
        app.state.settings, app.state.session_factory, datetime.now(UTC) + timedelta(days=8)
    )
    assert ok(await s.owner.get(f"{s.base}/takeouts")) == []
    assert (await s.owner.get(f"{url}/file")).status_code == 404


def test_every_table_is_taken_out_or_left_out_on_purpose():
    tables = {n for n, t in Base.metadata.tables.items() if "org_id" in t.c}
    assert set(takeout_service.LEFT_OUT) <= tables
    hidden = {
        f"{n}.{c.name}"
        for n in tables - set(takeout_service.LEFT_OUT)
        for c in Base.metadata.tables[n].c
        if takeout_service.SECRET.search(c.name)
    }
    assert hidden == {
        "extension_installs.secrets",
        "integrations.secret",
        "invitations.token_hash",
        "publications.password_hash",
        "share_links.passcode_hash",
        "share_links.token_hash",
        "webhook_endpoints.previous_secret",
        "webhook_endpoints.secret",
    }


def test_names_in_an_archive_are_safe():
    names = takeout_service._Names()
    assert names.of("library", "a/b:c.png") == "library/a b c.png"
    assert names.of("library", "A b C.png") == "library/A b C (2).png"
    assert names.of("library", "../..") == "library/Untitled"

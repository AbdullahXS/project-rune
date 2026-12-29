"""Client names for guests, actor names, profile, collections, storage usage and file cleanup."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.services import asset_service, blob_gc, media
from app.storage import blob_key
from tests.integration.biz import ok, png, save, upload_resource, with_image
from tests.integration.prod import studio

pytestmark = pytest.mark.integration

GRACE = timedelta(hours=72)


async def test_guest_sees_client_name_and_actor_names_only(people):
    s = await studio(people)
    workspace = ok(await s.guest.get(f"{s.base}/workspaces"))[0]
    assert workspace["client"] == {"id": s.client, "name": "acme co"}
    one = ok(await s.guest.get(f"{s.base}/workspaces/{s.ws}"))
    assert one["client"] == workspace["client"]
    assert (await s.guest.get(f"{s.base}/clients/{s.client}")).status_code == 403
    ok(await s.guest.post(f"{s.base}/requests", json={"workspace_id": s.ws, "title": "r"}), 201)
    items = ok(await s.guest.get(f"{s.base}/activity"))["items"]
    assert "guest-acme" in {i["actor_name"] for i in items}
    assert "@" not in str(items)


async def test_change_own_display_name(people):
    ann = await people.make("ann")
    changed = ok(await ann.patch("/auth/me", json={"display_name": "  Ann B "}))
    assert changed["display_name"] == "Ann B"
    assert ok(await ann.get("/auth/me"))["display_name"] == "Ann B"
    for body in ({"display_name": " "}, {"display_name": "x" * 121}, {"email": "a@b.co"}):
        assert (await ann.patch("/auth/me", json=body)).status_code == 422, body
    assert (await ann.client.patch("/auth/me", json={"display_name": "z"})).status_code == 403


async def test_resources_list_only_visible_collections(people):
    s = await studio(people)
    url = f"{s.base}/resources/{s.asset['id']}"
    ids = {}
    for name, workspace in (("client set", s.ws), ("agency only", None)):
        body = {"name": name, "workspace_id": workspace}
        ids[name] = ok(await s.owner.post(f"{s.base}/collections", json=body), 201)["id"]
        r = await s.owner.put(f"{s.base}/collections/{ids[name]}/items/{s.asset['id']}")
        assert r.status_code == 204, r.text
    assert [c["name"] for c in ok(await s.owner.get(url))["collections"]] == [
        "agency only",
        "client set",
    ]
    assert [c["name"] for c in ok(await s.guest.get(url))["collections"]] == ["client set"]
    listed = ok(await s.guest.get(f"{s.base}/resources"))["items"]
    assert listed[0]["collections"] == [{"id": ids["client set"], "name": "client set"}]


async def test_storage_usage_is_per_organisation_and_staff_only(people):
    a = await studio(people, "acme")
    e = await studio(people, "evil", (9, 8, 7))
    usage = ok(await a.owner.get(f"{a.base}/storage-usage"))
    assert usage == {"bytes": a.asset["bytes"], "files": 1}
    assert (await a.guest.get(f"{a.base}/storage-usage")).status_code == 403
    assert (await e.owner.get(f"{a.base}/storage-usage")).status_code == 404


async def _shas(app, org: str) -> set[str]:
    async with app.state.engine.connect() as conn:
        rows = await conn.execute(text("SELECT sha256 FROM blobs WHERE org_id = :o"), {"o": org})
        return {r[0] for r in rows}


async def _collect(app, **kw):
    later = datetime.now(UTC) + GRACE + timedelta(hours=1)
    return await blob_gc.collect(
        app.state.storage, app.state.session_factory, GRACE, now=later, **kw
    )


async def test_cleanup_removes_only_unreferenced_files(people, app):
    s = await studio(people)
    used = s.asset
    # In a project (link and snapshot), then deleted from the library.
    ok(await s.owner.post(f"/projects/{s.project['id']}/snapshots", json={}), 201)
    assert (await s.owner.delete(f"{s.base}/resources/{used['id']}")).status_code == 204
    orphan = await upload_resource(s.owner, s.org, png((3, 3, 3)))
    kept = await upload_resource(s.owner, s.org, png((4, 4, 4)))
    named = await upload_resource(s.owner, s.org, png((5, 5, 5)))
    async with app.state.engine.begin() as conn:
        await conn.execute(
            text("UPDATE resources SET deleted_at = now() WHERE id IN (:a, :b)"),
            {"a": orphan["id"], "b": named["id"]},
        )
    # Deleted things can be brought back, so their files stay until they are erased.
    assert (await _collect(app, dry_run=True))["blobs"] == 0
    async with app.state.engine.begin() as conn:
        await conn.execute(text("DELETE FROM resources WHERE deleted_at IS NOT NULL"))
    # Named by a document without being linked to the project.
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    ok(await save(s.owner, s.project, with_image(document, named)))
    all_files = {used["sha256"], orphan["sha256"], kept["sha256"], named["sha256"]}
    assert await _shas(app, s.org) == all_files

    early = await blob_gc.collect(app.state.storage, app.state.session_factory, GRACE)
    assert early["blobs"] == 0
    dry = await _collect(app, dry_run=True)
    assert dry == {"blobs": 1, "bytes": orphan["bytes"], "dry_run": True}
    assert await _shas(app, s.org) == all_files
    key = blob_key(org_id=s.org, user_id=None, sha256=orphan["sha256"])
    assert await app.state.storage.get(key)

    assert (await _collect(app))["blobs"] == 1
    assert await _shas(app, s.org) == all_files - {orphan["sha256"]}
    with pytest.raises(Exception):  # noqa: B017 - the adapter's "missing object" error
        await app.state.storage.get(key)
    # The same bytes can be uploaded again.
    again = await upload_resource(s.owner, s.org, png((3, 3, 3)))
    assert (await s.owner.get(f"{s.base}/resources/{again['id']}/download")).status_code == 200


async def test_cleanup_skips_a_file_an_upload_is_reusing(people, app):
    s = await studio(people)
    orphan = await upload_resource(s.owner, s.org, png((3, 3, 3)))
    async with app.state.engine.begin() as conn:
        await conn.execute(text("DELETE FROM resources WHERE id = :i"), {"i": orphan["id"]})
        await conn.execute(text("UPDATE blobs SET touched_at = now() - interval '10 days'"))
    file = media.process(png((3, 3, 3)))
    async with app.state.session_factory() as session, session.begin():
        await asset_service.store_blob(session, app.state.storage, file, org_id=s.org, user_id=None)
        # The upload has not committed: its lock makes the collector pass over the file.
        result = await blob_gc.collect(app.state.storage, app.state.session_factory, GRACE)
        assert result["blobs"] == 0
    # Once committed, the grace period starts again.
    result = await blob_gc.collect(app.state.storage, app.state.session_factory, GRACE)
    assert result["blobs"] == 0
    assert orphan["sha256"] in await _shas(app, s.org)

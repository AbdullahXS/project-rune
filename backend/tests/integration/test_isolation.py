"""Cross-tenant attacks, guest isolation and the Row-Level Security backstop."""

import uuid

import pytest
from sqlalchemy import text

from tests.integration.biz import (
    file_part,
    join,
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


async def _populate(owner, name: str) -> dict:
    """One of everything an organisation can own."""
    org = await make_org(owner, name)
    base = f"/orgs/{org}"
    client = ok(await owner.post(f"{base}/clients", json={"name": f"{name} client"}), 201)["id"]
    ws = await make_workspace(owner, org, f"{name} ws", client_id=client, restricted=True)
    team = ok(await owner.post(f"{base}/teams", json={"name": "T"}), 201)["id"]
    project = await make_project(owner, org, ws)
    snapshot = ok(
        await owner.post(f"/projects/{project['id']}/snapshots", json={"label": "s"}), 201
    )["id"]
    folder = ok(await owner.post(f"{base}/folders", json={"name": "F", "workspace_id": ws}), 201)
    resource = await upload_resource(
        owner, org, png((ord(name[1]), 1, 2)), folder_id=folder["id"], workspace_id=ws
    )
    collection = ok(
        await owner.post(f"{base}/collections", json={"name": "C", "workspace_id": ws}), 201
    )["id"]
    invitation = ok(
        await owner.post(f"{base}/invitations", json={"email": f"{name}@nowhere.example.com"}),
        201,
    )["id"]
    ok(await save(owner, project, with_image(project["document"], resource)))
    return {
        "org": org,
        "client": client,
        "ws": ws,
        "team": team,
        "project": project,
        "snapshot": snapshot,
        "folder": folder["id"],
        "resource": resource,
        "collection": collection,
        "invitation": invitation,
        "user": owner.id,
    }


async def test_foreign_ids_are_404_everywhere(people):
    ann, eve = await people.make("ann"), await people.make("eve")
    a = await _populate(ann, "acme")
    e = await _populate(eve, "evil")
    own, pid = f"/orgs/{e['org']}", a["project"]["id"]
    rid, sha = a["resource"]["id"], a["resource"]["sha256"]
    # Eve names Ann's ids, through Ann's organisation and through Eve's own.
    for base in (f"/orgs/{a['org']}", own):
        attacks = [
            ("get", f"{base}/workspaces/{a['ws']}", None),
            ("patch", f"{base}/workspaces/{a['ws']}", {"name": "pwn"}),
            ("get", f"{base}/workspaces/{a['ws']}/grants", None),
            ("put", f"{base}/workspaces/{a['ws']}/grants/{eve.id}", {"level": "edit"}),
            ("get", f"{base}/clients/{a['client']}", None),
            ("patch", f"{base}/clients/{a['client']}", {"name": "pwn"}),
            ("delete", f"{base}/clients/{a['client']}", None),
            ("patch", f"{base}/teams/{a['team']}", {"name": "pwn"}),
            ("delete", f"{base}/teams/{a['team']}", None),
            ("get", f"{base}/teams/{a['team']}/members", None),
            ("post", f"{base}/teams/{a['team']}/members", {"user_id": eve.id}),
            ("delete", f"{base}/invitations/{a['invitation']}", None),
            ("patch", f"{base}/members/{a['user']}", {"role": "viewer"}),
            ("delete", f"{base}/members/{a['user']}", None),
            ("get", f"{base}/resources/{rid}", None),
            ("patch", f"{base}/resources/{rid}", {"name": "pwn"}),
            ("delete", f"{base}/resources/{rid}", None),
            ("get", f"{base}/resources/{rid}/download", None),
            ("get", f"{base}/resources/{rid}/download-url", None),
            ("get", f"{base}/resources/{rid}/thumbnail", None),
            ("get", f"{base}/resources/{rid}/usage", None),
            ("patch", f"{base}/folders/{a['folder']}", {"name": "pwn"}),
            ("delete", f"{base}/folders/{a['folder']}", None),
            ("patch", f"{base}/collections/{a['collection']}", {"name": "pwn"}),
            ("delete", f"{base}/collections/{a['collection']}", None),
            ("put", f"{base}/collections/{a['collection']}/items/{rid}", None),
            ("put", f"{base}/collections/{e['collection']}/items/{rid}", None),
            ("delete", f"{base}/collections/{a['collection']}/items/{rid}", None),
        ]
        attacks += [
            ("get", f"/projects/{pid}", None),
            ("patch", f"/projects/{pid}", {"name": "pwn"}),
            ("put", f"/projects/{pid}/document", {"base_revision": 2, "document": {}}),
            ("delete", f"/projects/{pid}", None),
            ("get", f"/projects/{pid}/snapshots", None),
            ("post", f"/projects/{pid}/snapshots", {}),
            ("get", f"/projects/{pid}/snapshots/{a['snapshot']}", None),
            ("get", f"/projects/{e['project']['id']}/snapshots/{a['snapshot']}", None),
            ("get", f"/projects/{pid}/assets/{sha}", None),
            ("get", f"/projects/{e['project']['id']}/assets/{sha}", None),
            ("post", f"/projects/{pid}/move", {"workspace_id": e["ws"]}),
        ]
        for method, url, body in attacks:
            call = getattr(eve, method)
            r = await (call(url, json=body) if body is not None else call(url))
            assert r.status_code == 404, f"{method} {url}: {r.status_code} {r.text}"
        r = await eve.post(f"/projects/{pid}/assets", files=file_part(png()))
        assert r.status_code == 404, r.text


async def test_foreign_ids_in_bodies_and_queries(people):
    ann, eve = await people.make("ann"), await people.make("eve")
    a = await _populate(ann, "acme")
    e = await _populate(eve, "evil")
    base = f"/orgs/{e['org']}"
    project = e["project"]
    for method, url, body in [
        ("post", f"{base}/projects", {"name": "x", "workspace_id": a["ws"]}),
        ("post", f"{base}/workspaces", {"name": "x", "client_id": a["client"]}),
        ("post", f"{base}/folders", {"name": "x", "workspace_id": a["ws"]}),
        ("post", f"{base}/folders", {"name": "x", "parent_id": a["folder"]}),
        ("patch", f"{base}/folders/{e['folder']}", {"parent_id": a["folder"]}),
        ("post", f"{base}/collections", {"name": "x", "workspace_id": a["ws"]}),
        ("patch", f"{base}/resources/{e['resource']['id']}", {"workspace_id": a["ws"]}),
        ("patch", f"{base}/resources/{e['resource']['id']}", {"folder_id": a["folder"]}),
        ("post", f"{base}/invitations", {"email": "z@example.com", "workspace_ids": [a["ws"]]}),
        ("post", f"{base}/teams/{e['team']}/members", {"user_id": ann.id}),
        ("put", f"{base}/workspaces/{e['ws']}/grants/{ann.id}", {"level": "edit"}),
    ]:
        r = await getattr(eve, method)(url, json=body)
        assert r.status_code == 404, f"{method} {url}: {r.status_code} {r.text}"
    for fields in ({"workspace_id": a["ws"]}, {"folder_id": a["folder"]}):
        r = await eve.post(f"{base}/resources", files=file_part(png()), data=fields)
        assert r.status_code == 404, r.text
    for query in (
        f"workspace_id={a['ws']}",
        f"folder_id={a['folder']}",
        f"collection_id={a['collection']}",
    ):
        assert ok(await eve.get(f"{base}/resources?{query}"))["items"] == []
    assert (await eve.get(f"{base}/projects?workspace_id={a['ws']}")).status_code == 404
    # A personal project cannot be moved into someone else's workspace.
    mine = ok(await eve.post("/projects", json={"name": "p"}), 201)
    r = await eve.post(f"/projects/{mine['id']}/move", json={"workspace_id": a["ws"]})
    assert r.status_code == 404
    # Naming another tenant's blob in a document grants nothing.
    ok(await save(eve, project, with_image(project["document"], a["resource"])))
    r = await eve.get(f"/projects/{project['id']}/assets/{a['resource']['sha256']}")
    assert r.status_code == 404
    r = await eve.post(f"/projects/{project['id']}/snapshots", json={})
    assert r.status_code == 201
    assert ok(await ann.get(f"/orgs/{a['org']}/resources/{a['resource']['id']}/usage")) != []


async def test_guests_of_two_clients_never_see_each_other(people):
    owner = await people.make("owner")
    org = await make_org(owner, "Agency")
    base = f"/orgs/{org}"
    sides = {}
    for name, colour in (("globex", (1, 2, 3)), ("initech", (4, 5, 6))):
        client = ok(await owner.post(f"{base}/clients", json={"name": name}), 201)["id"]
        ws = await make_workspace(owner, org, name, client_id=client)
        project = await make_project(owner, org, ws, f"{name} site")
        resource = await upload_resource(owner, org, png(colour), workspace_id=ws, name=name)
        ok(await save(owner, project, with_image(project["document"], resource)))
        guest = await join(owner, org, await people.make(f"guest-{name}"), "guest", [ws], "view")
        sides[name] = {
            "ws": ws,
            "project": project,
            "resource": resource,
            "guest": guest,
            "client": client,
        }
    shared = await upload_resource(owner, org, png((9, 9, 9)), name="agency-internal")

    mine, theirs = sides["globex"], sides["initech"]
    guest = mine["guest"]
    assert [w["id"] for w in ok(await guest.get(f"{base}/workspaces"))] == [mine["ws"]]
    assert [p["id"] for p in ok(await guest.get(f"{base}/projects"))["items"]] == [
        mine["project"]["id"]
    ]
    assert [r["id"] for r in ok(await guest.get(f"{base}/resources"))["items"]] == [
        mine["resource"]["id"]
    ]
    ok(await guest.get(f"/projects/{mine['project']['id']}"))
    sha = mine["resource"]["sha256"]
    assert (await guest.get(f"/projects/{mine['project']['id']}/assets/{sha}")).status_code == 200
    for url in [
        f"/projects/{theirs['project']['id']}",
        f"/projects/{mine['project']['id']}/assets/{theirs['resource']['sha256']}",
        f"{base}/workspaces/{theirs['ws']}",
        f"{base}/projects?workspace_id={theirs['ws']}",
        f"{base}/resources/{theirs['resource']['id']}",
        f"{base}/resources/{theirs['resource']['id']}/download",
        f"{base}/resources/{shared['id']}",
    ]:
        assert (await guest.get(url)).status_code == 404, url
    # Internal directory is closed to guests.
    for url in (
        f"{base}/members",
        f"{base}/clients",
        f"{base}/teams",
        f"{base}/clients/{theirs['client']}",
    ):
        assert (await guest.get(url)).status_code == 403, url
    # View-only grant: reading works, writing does not.
    assert (await save(guest, mine["project"], mine["project"]["document"])).status_code == 403
    assert (await guest.delete(f"/projects/{mine['project']['id']}")).status_code == 403
    r = await guest.post(
        f"{base}/resources", files=file_part(png()), data={"workspace_id": mine["ws"]}
    )
    assert r.status_code == 403
    r = await guest.post(f"{base}/resources", files=file_part(png()))
    assert r.status_code == 404
    events = ok(await guest.get(f"{base}/activity"))["items"]
    assert events and {e["workspace_id"] for e in events} == {mine["ws"]}
    # The library's duplicate report and usage never cross the wall.
    assert ok(await guest.get(f"{base}/resources/duplicates")) == []


async def test_restricted_workspace_needs_a_grant(people):
    owner, creator, viewer = [await people.make(n) for n in ("owner", "creator", "viewer")]
    org = await make_org(owner)
    await join(owner, org, creator, "creator")
    await join(owner, org, viewer, "viewer")
    ws = await make_workspace(owner, org, "Secret", restricted=True)
    project = await make_project(owner, org, ws)
    url = f"/projects/{project['id']}"
    assert (await creator.get(url)).status_code == 404
    assert ok(await creator.get(f"/orgs/{org}/workspaces")) == []
    grant = f"/orgs/{org}/workspaces/{ws}/grants"
    ok(await owner.put(f"{grant}/{creator.id}", json={"level": "view"}))
    ok(await creator.get(url))
    assert (await save(creator, project, project["document"])).status_code == 403
    ok(await owner.put(f"{grant}/{creator.id}", json={"level": "edit"}))
    ok(await save(creator, project, project["document"]))
    # A viewer never edits, whatever the grant says.
    ok(await owner.put(f"{grant}/{viewer.id}", json={"level": "edit"}))
    assert (await save(viewer, project, project["document"])).status_code == 403
    assert (await owner.delete(f"{grant}/{creator.id}")).status_code == 204
    assert (await creator.get(url)).status_code == 404


async def test_removed_member_keeps_nothing(people):
    owner, bob = await people.make("owner"), await people.make("bob")
    org = await make_org(owner)
    await join(owner, org, bob, "creator")
    ws = await make_workspace(owner, org, "W")
    project = await make_project(bob, org, ws)  # bob is the row's owner_id
    assert ok(await bob.get("/projects"))["items"] == []  # not a personal project
    assert (await owner.delete(f"/orgs/{org}/members/{bob.id}")).status_code == 204
    assert (await bob.get(f"/projects/{project['id']}")).status_code == 404
    ok(await owner.get(f"/projects/{project['id']}"))


async def test_row_level_security_blocks_unfiltered_queries(people, app):
    ann, eve = await people.make("ann"), await people.make("eve")
    a = await _populate(ann, "acme")
    e = await _populate(eve, "evil")
    async with app.state.engine.connect() as conn:
        tables = (
            await conn.execute(
                text(
                    "SELECT c.table_name, k.relrowsecurity, k.relforcerowsecurity "
                    "FROM information_schema.columns c JOIN pg_class k ON k.oid = "
                    "to_regclass('public.' || c.table_name) "
                    "WHERE c.table_schema = 'public' AND c.column_name = 'org_id'"
                )
            )
        ).all()
    names = sorted(t[0] for t in tables)
    assert len(names) >= 17
    assert all(enabled and forced for _, enabled, forced in tables), tables

    async def rows(tenant: str | None, table: str, column: str = "org_id") -> set[str]:
        async with app.state.engine.connect() as conn, conn.begin():
            await conn.execute(text("SET LOCAL ROLE rune_app"))
            if tenant:
                await conn.execute(text("SELECT set_config('app.org_id', :o, true)"), {"o": tenant})
            result = await conn.execute(text(f"SELECT {column} FROM {table}"))  # noqa: S608
            return {str(r[0]) for r in result.all()}

    populated = {
        "memberships", "invitations", "teams", "clients", "workspaces", "projects", "blobs",
        "project_assets", "resource_folders", "resources", "collections", "resource_usages",
        "activity",
    }  # fmt: skip
    for table in names:
        seen = await rows(a["org"], table)
        assert seen <= {a["org"]}, table
        assert await rows(None, table) == set(), table
        assert await rows(str(uuid.uuid4()), table) == set(), table
        if table in populated:
            assert seen == {a["org"]}, table
    assert await rows(a["org"], "organisations", "id") == {a["org"]}
    assert await rows(a["org"], "project_snapshots", "id") == {a["snapshot"]}
    assert await rows(e["org"], "project_snapshots", "id") == {e["snapshot"]}

    async with app.state.engine.connect() as conn:
        for statement in (
            "SELECT password_hash FROM users",
            "SELECT * FROM refresh_tokens",
            "SELECT * FROM user_mfa",
            "SELECT * FROM push_devices",
        ):
            async with conn.begin():
                await conn.execute(text("SET LOCAL ROLE rune_app"))
                with pytest.raises(Exception, match="permission denied"):
                    await conn.execute(text(statement))
            await conn.rollback()
    # Writing into another tenant is rejected too.
    async with app.state.engine.connect() as conn:
        await conn.execute(text("SET LOCAL ROLE rune_app"))
        await conn.execute(text("SELECT set_config('app.org_id', :o, true)"), {"o": a["org"]})
        with pytest.raises(Exception, match="row-level security"):
            await conn.execute(
                text("INSERT INTO teams (id, org_id, name) VALUES (:i, :o, 'x')"),
                {"i": uuid.uuid4(), "o": e["org"]},
            )

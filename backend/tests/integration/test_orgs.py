"""Organisations, memberships, roles and invitations."""

import asyncio
import uuid

import pytest
from sqlalchemy import text

from tests.integration.biz import join, make_org, make_workspace, ok, run_jobs

pytestmark = pytest.mark.integration


async def _role(actor, org, user_id):
    rows = ok(await actor.get(f"/orgs/{org}/members"))
    return next((m["role"] for m in rows if m["user_id"] == user_id), None)


async def test_create_list_update_delete(people):
    ann = await people.make("ann")
    org = await make_org(ann, "Acme Studio")
    listed = ok(await ann.get("/orgs"))
    assert [(o["id"], o["role"], o["slug"]) for o in listed] == [(org, "owner", "acme-studio")]
    second = ok(await ann.post("/orgs", json={"name": "Acme Studio"}), 201)
    assert second["slug"] != "acme-studio"
    updated = ok(
        await ann.patch(f"/orgs/{org}", json={"profile": {"industry": "Design"}, "name": "Acme"})
    )
    assert updated["name"] == "Acme" and updated["profile"]["industry"] == "Design"
    assert (await ann.patch(f"/orgs/{org}", json={"name": None})).status_code == 422
    assert (await ann.patch(f"/orgs/{org}", json={"slug": "x"})).status_code == 422
    assert (await ann.delete(f"/orgs/{org}")).status_code == 204
    assert (await ann.get(f"/orgs/{org}")).status_code == 404
    assert [o["id"] for o in ok(await ann.get("/orgs"))] == [second["id"]]


async def test_non_members_and_unknown_ids_look_the_same(people):
    ann, eve = await people.make("ann"), await people.make("eve")
    org = await make_org(ann)
    for target in (org, str(uuid.uuid4())):
        for r in [
            await eve.get(f"/orgs/{target}"),
            await eve.patch(f"/orgs/{target}", json={"name": "x"}),
            await eve.delete(f"/orgs/{target}"),
            await eve.get(f"/orgs/{target}/members"),
            await eve.get(f"/orgs/{target}/workspaces"),
            await eve.get(f"/orgs/{target}/activity"),
            await eve.post(f"/orgs/{target}/leave"),
            await eve.post(f"/orgs/{target}/invitations", json={"email": "x@example.com"}),
        ]:
            assert r.status_code == 404, f"{r.request.method} {r.request.url} {r.text}"


async def test_role_escalation_is_refused(people):
    owner, admin, manager, creator = [
        await people.make(n) for n in ("owner", "admin", "manager", "creator")
    ]
    org = await make_org(owner)
    await join(owner, org, admin, "admin")
    await join(owner, org, manager, "manager")
    await join(owner, org, creator, "creator")
    member = f"/orgs/{org}/members"
    # Only admins and up manage members.
    for who, target, role in [(manager, creator, "viewer"), (creator, creator, "owner")]:
        r = await who.patch(f"{member}/{target.id}", json={"role": role})
        assert r.status_code == 403, r.text
    assert (await creator.delete(f"{member}/{manager.id}")).status_code == 403
    # Admins cannot mint owners, promote themselves, or touch the owner.
    for target, role in [(creator, "owner"), (admin, "owner"), (owner, "viewer")]:
        r = await admin.patch(f"{member}/{target.id}", json={"role": role})
        assert r.status_code == 403, r.text
    assert (await admin.delete(f"{member}/{owner.id}")).status_code == 403
    # Invitations obey the same ceiling.
    invite = f"/orgs/{org}/invitations"
    for who, role, code in [
        (admin, "owner", 403),
        (manager, "admin", 403),
        (manager, "manager", 201),
        (creator, "guest", 403),
    ]:
        r = await who.post(invite, json={"email": f"{role}-x@example.com", "role": role})
        assert r.status_code == code, r.text
    assert await _role(owner, org, creator.id) == "creator"


async def test_suspended_member_loses_access(people):
    owner, bob = await people.make("owner"), await people.make("bob")
    org = await make_org(owner)
    await join(owner, org, bob, "admin")
    ok(await owner.patch(f"/orgs/{org}/members/{bob.id}", json={"status": "suspended"}))
    assert (await bob.get(f"/orgs/{org}")).status_code == 404
    assert ok(await bob.get("/orgs")) == []
    ok(await owner.patch(f"/orgs/{org}/members/{bob.id}", json={"status": "active"}))
    ok(await bob.get(f"/orgs/{org}"))


async def test_last_owner_is_protected(people):
    owner, bob = await people.make("owner"), await people.make("bob")
    org = await make_org(owner)
    await join(owner, org, bob, "admin")
    me = f"/orgs/{org}/members/{owner.id}"
    for r in [
        await owner.patch(me, json={"role": "admin"}),
        await owner.patch(me, json={"status": "suspended"}),
        await owner.delete(me),
        await owner.post(f"/orgs/{org}/leave"),
    ]:
        assert r.status_code == 409 and r.json()["error"]["code"] == "last_owner", r.text
    ok(await owner.patch(f"/orgs/{org}/members/{bob.id}", json={"role": "owner"}))
    assert (await owner.post(f"/orgs/{org}/leave")).status_code == 204


@pytest.mark.parametrize("round_", range(3))
async def test_two_owners_cannot_both_leave_at_once(people, app, round_):
    a, b = await people.make("a"), await people.make("b")
    org = await make_org(a)
    await join(a, org, b, "admin")
    ok(await a.patch(f"/orgs/{org}/members/{b.id}", json={"role": "owner"}))
    results = await asyncio.gather(a.post(f"/orgs/{org}/leave"), b.post(f"/orgs/{org}/leave"))
    assert sorted(r.status_code for r in results) == [204, 409]
    async with app.state.engine.connect() as conn:
        owners = await conn.scalar(
            text("SELECT count(*) FROM memberships WHERE role = 'owner' AND status = 'active'")
        )
    assert owners == 1


async def test_invitation_rules(people, app):
    owner = await people.make("owner")
    org = await make_org(owner)
    url = f"/orgs/{org}/invitations"
    created = ok(await owner.post(url, json={"email": "New@Example.com", "role": "viewer"}), 201)
    # No SMTP: nothing was "sent", and the link token is handed to the inviter instead.
    assert created["email_queued"] is False and created["token"]
    token = created["token"]
    async with app.state.engine.connect() as conn:
        stored = (await conn.execute(text("SELECT * FROM invitations"))).mappings().one()
        queued = await conn.scalar(text("SELECT string_agg(payload::text, '') FROM jobs_queue"))
    assert token not in str(dict(stored)) and token not in queued

    anonymous = people.client()
    preview = ok(await anonymous.post("/invitations/preview", json={"token": token}))
    assert preview["organisation_name"] == "Acme" and preview["email"] == "new@example.com"
    bad = await anonymous.post("/invitations/preview", json={"token": "x" * 43})
    assert bad.status_code == 404
    assert (await anonymous.post("/invitations/accept", json={"token": token})).status_code == 401

    other = await people.make("other")
    r = await other.post("/invitations/accept", json={"token": token})
    assert r.status_code == 403 and r.json()["error"]["code"] == "invitation_email_mismatch"

    new = await people.make("new")
    assert ok(await new.post("/invitations/accept", json={"token": token}))["role"] == "viewer"
    assert (await new.post("/invitations/accept", json={"token": token})).status_code == 410
    r = await owner.post(url, json={"email": new.email})
    assert r.status_code == 409
    assert await run_jobs(app) >= 1
    assert list((app.state.settings.var_dir / "outbox").glob("*.eml"))


@pytest.mark.parametrize("how", ["revoked", "expired", "superseded", "inviter_demoted"])
async def test_dead_invitations_cannot_be_used(people, app, how):
    owner, admin = await people.make("owner"), await people.make("admin")
    org = await make_org(owner)
    await join(owner, org, admin, "admin")
    url = f"/orgs/{org}/invitations"
    new = await people.make("new")
    made = ok(await admin.post(url, json={"email": new.email, "role": "admin"}), 201)
    if how == "revoked":
        assert (await owner.delete(f"{url}/{made['id']}")).status_code == 204
    elif how == "expired":
        async with app.state.engine.begin() as conn:
            await conn.execute(text("UPDATE invitations SET expires_at = now() - interval '1s'"))
    elif how == "superseded":
        ok(await admin.post(url, json={"email": new.email, "role": "viewer"}), 201)
    else:
        ok(await owner.patch(f"/orgs/{org}/members/{admin.id}", json={"role": "creator"}))
    r = await new.post("/invitations/accept", json={"token": made["token"]})
    assert r.status_code == 410, r.text
    assert ok(await new.get("/orgs")) == []


async def test_teams_and_clients(people):
    owner, viewer, outsider = [await people.make(n) for n in ("owner", "viewer", "outsider")]
    org = await make_org(owner)
    await join(owner, org, viewer, "viewer")
    base = f"/orgs/{org}"
    team = ok(await owner.post(f"{base}/teams", json={"name": "Design"}), 201)
    assert (await owner.post(f"{base}/teams", json={"name": "Design"})).status_code == 409
    add = f"{base}/teams/{team['id']}/members"
    assert (await owner.post(add, json={"user_id": outsider.id})).status_code == 404
    assert (await owner.post(add, json={"user_id": viewer.id})).status_code == 204
    assert [m["user_id"] for m in ok(await viewer.get(add))] == [viewer.id]
    assert (await viewer.post(f"{base}/teams", json={"name": "x"})).status_code == 403
    assert (await viewer.post(f"{base}/clients", json={"name": "x"})).status_code == 403
    client = ok(await owner.post(f"{base}/clients", json={"name": "Globex"}), 201)
    ws = await make_workspace(owner, org, "Globex web", client_id=client["id"])
    assert (await owner.delete(f"{base}/clients/{client['id']}")).status_code == 409
    changed = ok(await owner.patch(f"{base}/clients/{client['id']}", json={"status": "archived"}))
    assert changed["status"] == "archived"
    ok(await owner.patch(f"{base}/workspaces/{ws}", json={"archived": True}))
    r = await owner.post(f"{base}/projects", json={"name": "x", "workspace_id": ws})
    assert r.status_code == 409 and r.json()["error"]["code"] == "workspace_archived"
    assert (await owner.delete(f"{base}/teams/{team['id']}/members/{viewer.id}")).status_code == 204
    assert (await owner.delete(f"{base}/teams/{team['id']}")).status_code == 204

"""Every open link of an organisation in one list, and what becomes of them when a person goes."""

import pytest
from sqlalchemy import text

from tests.integration.biz import join, ok
from tests.integration.conftest import PASSWORD
from tests.integration.prod import make_delivery, make_review, studio

pytestmark = pytest.mark.integration


async def setting(people):
    """A studio whose manager has made a review link for a private address of their own."""
    s = await studio(people)
    mia = await join(s.owner, s.org, await people.make("mia"), "manager")
    review = await make_review(s)
    body = {
        "permissions": ["view", "comment"],
        "expires_in_days": 365,
        "recipient_email": "mia.private@example.com",
    }
    link = ok(await mia.post(f"{s.base}/reviews/{review['id']}/links", json=body), 201)
    return s, mia, review, link


async def send(s, *addresses: str) -> list[dict]:
    delivery, _ = await make_delivery(s)
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    body = {"recipients": [{"email": a} for a in addresses], "override_reason": "agreed"}
    return ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/send", json=body))["links"]


async def listed(s, who=None) -> list[dict]:
    return ok(await (who or s.owner).get(f"{s.base}/open-links"))


async def told(who) -> list[dict]:
    found = ok(await who.get("/notifications"))["items"]
    return [n for n in found if n["kind"] == "member.links_open"]


async def test_the_list_names_the_maker_and_where_each_link_leads(people):
    s, mia, review, link = await setting(people)
    [sent] = await send(s, "cleo@example.com")
    ok(await people.client().get(f"/share/{link['token']}"))
    found = {row["id"]: row for row in await listed(s)}
    assert set(found) == {link["id"], sent["link_id"]}
    mine = found[link["id"]]
    assert (mine["kind"], mine["target_id"], mine["title"]) == ("review", review["id"], "Proof")
    assert mine["workspace_name"] == "acme ws" and mine["client_name"] == "acme co"
    assert mine["recipient_email"] == "mia.private@example.com" and mine["last_used_at"]
    assert mine["maker"] == {"id": mia.id, "name": "mia", "status": "active"}
    other = found[sent["link_id"]]
    assert (other["kind"], other["title"]) == ("delivery", "Final files")
    assert other["last_used_at"] is None and other["maker"]["id"] == s.owner.id
    assert "token" not in str(found).lower()
    assert [r["id"] for r in ok(await s.owner.get(f"{s.base}/open-links?maker={mia.id}"))] == [
        link["id"]
    ]


async def test_only_what_still_opens_is_listed(people, app):
    s, _, _, link = await setting(people)
    first, second = await send(s, "cleo@example.com", "sam@example.com")
    assert (await s.owner.delete(f"{s.base}/share-links/{first['link_id']}")).status_code == 204
    async with app.state.engine.begin() as conn:
        await conn.execute(
            text("UPDATE share_links SET expires_at = now() WHERE id = :id"),
            {"id": second["link_id"]},
        )
    assert [r["id"] for r in await listed(s)] == [link["id"]]
    # Deleting the project withdraws its reviews, so the link opens nothing.
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    assert await listed(s) == []


async def test_only_those_who_manage_the_organisation_see_it(people):
    s, mia, _, _ = await setting(people)
    other = await studio(people, "z")
    assert len(await listed(s, mia)) == 1
    for who, status in ((s.maker, 403), (s.guest, 403), (other.owner, 404)):
        assert (await who.get(f"{s.base}/open-links")).status_code == status
    assert await listed(other) == []


async def test_removing_somebody_can_end_their_links_and_only_theirs(people):
    s, mia, _, link = await setting(people)
    [sent] = await send(s, "cleo@example.com")
    public = people.client()
    removed = await s.owner.delete(f"{s.base}/members/{mia.id}?links=end")
    assert removed.status_code == 204, removed.text
    assert (await public.get(f"/share/{link['token']}")).status_code == 404
    ok(await public.get(f"/share/{sent['token']}"))
    assert [r["id"] for r in await listed(s)] == [sent["link_id"]]
    log = ok(await s.owner.get(f"{s.base}/security-log"))["items"]
    [entry] = [e for e in log if e["kind"] == "member.removed"]
    assert entry["meta"] == {"links": "ended", "count": 1}
    assert [e["kind"] for e in log].count("share_link.revoked") == 1


async def test_without_an_answer_client_work_goes_on_and_is_not_forgotten(people):
    s, mia, _, link = await setting(people)
    ada = await join(s.owner, s.org, await people.make("ada"), "admin")
    assert (await s.owner.delete(f"{s.base}/members/{mia.id}")).status_code == 204
    ok(await people.client().get(f"/share/{link['token']}"))
    [row] = await listed(s)
    assert row["maker"] == {"id": mia.id, "name": "mia", "status": "left"}
    for who in (s.owner, ada):
        [notice] = await told(who)
        assert notice["title"] == "1 link made by mia still opens"
        assert notice["org_id"] == s.org
    assert await told(s.maker) == []
    log = ok(await s.owner.get(f"{s.base}/security-log"))["items"]
    [entry] = [e for e in log if e["kind"] == "member.removed"]
    assert entry["meta"] == {"links": "kept", "count": 1}


async def test_whoever_goes_by_themselves_is_noticed_too(people):
    s, mia, _, _ = await setting(people)
    assert (await mia.post(f"{s.base}/leave")).status_code == 204
    assert (await listed(s))[0]["maker"]["status"] == "left"
    assert len(await told(s.owner)) == 1
    # Nobody is bothered about somebody who leaves nothing open.
    assert (await s.maker.post(f"{s.base}/leave")).status_code == 204
    assert len(await told(s.owner)) == 1


async def test_an_erased_account_is_noticed_and_not_named(people):
    s, mia, _, _ = await setting(people)
    gone = await mia.post("/account/delete", json={"password": PASSWORD})
    assert gone.status_code == 204, gone.text
    [row] = await listed(s)
    assert row["maker"] == {"id": mia.id, "name": "Deleted user", "status": "left"}
    [notice] = await told(s.owner)
    assert "mia" not in notice["title"]


async def test_a_suspended_maker_is_marked(people):
    s, mia, _, _ = await setting(people)
    ok(await s.owner.patch(f"{s.base}/members/{mia.id}", json={"status": "suspended"}))
    assert (await listed(s))[0]["maker"]["status"] == "suspended"
    assert len(await told(s.owner)) == 1

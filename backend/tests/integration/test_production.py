"""Requests, jobs, reviews and deliveries, end to end."""

import io
import json
import zipfile
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.services import periodic
from tests.integration.biz import file_part, ok, png, run_jobs
from tests.integration.prod import (
    add_view,
    edit_project,
    make_delivery,
    make_job,
    make_review,
    studio,
)

pytestmark = pytest.mark.integration

BRIEF = {
    "objective": "Sell spring",
    "deliverables": [{"name": "Hero", "format": "png", "width": 16, "height": 9, "quantity": 1}],
}


async def test_request_to_client_receipt(people, app):
    s = await studio(people)
    base = s.base
    request = ok(
        await s.guest.post(
            f"{base}/requests",
            json={"workspace_id": s.ws, "title": "Spring banners", "brief": BRIEF},
        ),
        201,
    )
    rid = request["id"]
    ok(
        await s.guest.post(f"{base}/requests/{rid}/attachments", files=file_part(png())),
        201,
    )
    assert len(ok(await s.owner.get(f"{base}/requests/{rid}/attachments"))) == 1
    assert (await s.guest.post(f"{base}/requests/{rid}/accept")).status_code == 403

    job = ok(await s.owner.post(f"{base}/requests/{rid}/accept"))
    assert ok(await s.owner.post(f"{base}/requests/{rid}/accept"))["id"] == job["id"]
    assert job["status"] == "backlog"
    jid = job["id"]
    assert ok(await s.owner.get(f"{base}/jobs/{jid}/brief"))["content"]["objective"]
    job = ok(await s.owner.post(f"{base}/jobs/{jid}/project", json={}), 201)
    assert ok(await s.owner.get(f"/projects/{job['project_id']}"))["kind"] == "graphic"
    assert (await s.owner.post(f"{base}/jobs/{jid}/project", json={})).status_code == 409
    # Work happens in the studio's existing project, so point the job at it.
    job = ok(
        await s.owner.patch(
            f"{base}/jobs/{jid}",
            json={
                "version": job["version"],
                "project_id": s.project["id"],
                "assignee_ids": [s.maker.id],
            },
        )
    )
    ok(await s.maker.post(f"{base}/jobs/{jid}/transition", json={"to": "in_production"}))

    review = await make_review(
        s,
        job_id=jid,
        member_ids=[s.maker.id],
        external=[{"name": "Cleo", "email": "cleo@client.example.com"}],
        view_id=await add_view(s, {"f1.png": png((1, 2, 3))}),
    )
    assert ok(await s.owner.get(f"{base}/jobs/{jid}"))["status"] == "in_review"
    token = review["links"][0]["token"]
    public = people.client()
    shared = ok(await public.get(f"/share/{token}"))
    assert shared["review"]["status"] == "open"
    pages = ok(await public.get(f"/share/{token}/pages"))["pages"]
    assert (await public.get(f"/share/{token}/files/f1.png")).status_code == 200
    comment = ok(
        await public.post(
            f"/share/{token}/comments",
            json={
                "body": "Bigger logo",
                "page_id": pages[0]["id"],
                "x": 10,
                "y": 20,
            },
        ),
        201,
    )
    assert comment["verified"] is False and comment["author_name"] == "Cleo"
    ok(
        await s.maker.post(
            f"{base}/reviews/{review['id']}/comments",
            json={"body": "internal note", "internal": True},
        ),
        201,
    )
    assert [c["body"] for c in ok(await public.get(f"/share/{token}/comments"))] == ["Bigger logo"]
    ok(
        await s.owner.post(
            f"{base}/reviews/{review['id']}/comments/{comment['id']}/resolve",
            json={"resolved": True},
        )
    )
    seen = ok(await s.guest.get(f"{base}/reviews/{review['id']}/comments"))
    assert [c["author_email"] for c in seen] == [""]
    outcome = ok(
        await public.post(
            f"/share/{token}/decision", json={"decision": "changes_requested", "note": "logo"}
        )
    )
    assert outcome["review_status"] == "changes_requested"
    assert ok(await s.owner.get(f"{base}/jobs/{jid}"))["status"] == "changes_requested"
    r = await public.post(f"/share/{token}/decision", json={"decision": "approved"})
    assert r.status_code == 409

    await edit_project(s, "Bigger logo")
    second = ok(await s.owner.post(f"{base}/reviews/{review['id']}/rounds", json={}), 201)
    assert second["round"] == 2
    assert ok(await s.owner.get(f"{base}/reviews/{review['id']}"))["status"] == "superseded"
    token2 = second["links"][0]["token"]
    # The first round's link still shows what was reviewed then.
    assert ok(await public.get(f"/share/{token}/pages"))["pages"] == pages
    ok(await public.post(f"/share/{token2}/decision", json={"decision": "approved"}))
    assert ok(await s.owner.get(f"{base}/reviews/{second['id']}"))["status"] == "open"
    done = ok(
        await s.maker.post(f"{base}/reviews/{second['id']}/decision", json={"decision": "approved"})
    )
    assert done["status"] == "approved"
    assert ok(await s.owner.get(f"{base}/jobs/{jid}"))["status"] == "approved"

    delivery, item = await make_delivery(s, second["id"], job_id=jid)
    assert item["approval_status"] == "approved"
    ready = ok(await s.owner.post(f"{base}/deliveries/{delivery}/ready"))
    path = ready["items"][0]["path"]
    assert path == "acme co_Spring campaign_Hero_16x9_v1.png"
    sent = ok(
        await s.owner.post(
            f"{base}/deliveries/{delivery}/send",
            json={"recipients": [{"name": "Cleo", "email": "cleo@client.example.com"}]},
        )
    )
    assert ok(await s.owner.get(f"{base}/jobs/{jid}"))["status"] == "delivered"
    link = sent["links"][0]["token"]
    assert (await public.get(f"/share/{link}/archive")).status_code == 409
    await run_jobs(app)
    view = ok(await public.get(f"/share/{link}"))["delivery"]
    assert view["archive_ready"] and view["items"][0]["approval_status"] == "approved"
    r = await public.get(f"/share/{link}/archive")
    assert r.status_code == 200
    assert r.headers["cache-control"].endswith("no-store")
    with zipfile.ZipFile(io.BytesIO(r.content)) as archive:
        assert sorted(archive.namelist()) == sorted([path, "manifest.json", "manifest.txt"])
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["files"][0]["approval_status"] == "approved"
        assert manifest["files"][0]["approved_round"] == 2
        assert "APPROVED (review round 2)" in archive.read("manifest.txt").decode()
    one = await public.get(f"/share/{link}/items/{view['items'][0]['id']}/download")
    assert one.status_code == 200 and "attachment" in one.headers["content-disposition"]
    first = ok(await public.post(f"/share/{link}/receipt", json={}))
    assert ok(await public.post(f"/share/{link}/receipt", json={})) == first
    events = ok(await s.owner.get(f"{base}/deliveries/{delivery}"))["events"]
    assert [e["kind"] for e in events] == ["sent", "downloaded", "downloaded", "received"]
    kinds = [n["kind"] for n in ok(await s.owner.get("/notifications?limit=100"))["items"]]
    assert kinds.count("delivery.downloaded") == 1 and "review.decided" in kinds
    assert ok(await s.owner.get(f"{base}/activity?limit=100"))["items"]
    hits = ok(await s.owner.get(f"{base}/search?q=a.png&types=resource"))
    assert [h["id"] for h in hits] == [s.asset["id"]]
    assert await run_jobs(app) >= 0
    # Deleting the project withdraws the review links.
    assert (await s.owner.delete(f"/projects/{s.project['id']}")).status_code == 204
    assert (await public.get(f"/share/{token2}")).status_code == 404
    # Sent records are immutable.
    for method, url, body in [
        ("patch", f"{base}/deliveries/{delivery}", {"title": "x"}),
        ("delete", f"{base}/deliveries/{delivery}", None),
        ("delete", f"{base}/deliveries/{delivery}/items/{item['id']}", None),
        ("post", f"{base}/deliveries/{delivery}/ready", None),
        ("post", f"{base}/deliveries/{delivery}/send", {}),
    ]:
        call = getattr(s.owner, method)
        r = await (call(url, json=body) if body is not None else call(url))
        assert r.status_code == 409, f"{method} {url}: {r.text}"


async def test_approval_status_tells_the_truth(people, app):
    s = await studio(people)
    review = await make_review(s, member_ids=[s.maker.id])
    ok(await s.maker.post(f"{s.base}/reviews/{review['id']}/decision",
                          json={"decision": "approved"}))  # fmt: skip
    delivery, item = await make_delivery(s, review["id"])
    assert item["approval_status"] == "approved"
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    await edit_project(s, "Changed after approval")
    url = f"{s.base}/deliveries/{delivery}/send"
    r = await s.owner.post(url, json={})
    assert r.status_code == 409 and r.json()["error"]["code"] == "unapproved_items"
    assert (await s.maker.post(url, json={"override_reason": "rush"})).status_code == 403
    ok(await s.owner.post(url, json={"override_reason": "client asked"}))
    detail = ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))
    assert detail["items"][0]["approval_status"] == "not approved"
    assert detail["override_reason"] == "client asked"
    assert [e["kind"] for e in detail["events"]] == ["override", "sent"]
    assert "client asked" not in json.dumps(detail["manifest"])
    # A file added after the project changed cannot claim the old approval.
    _, late = await make_delivery(s, review["id"])
    assert late["approval_status"] == "not approved"


async def test_share_permissions_passcodes_and_revocation(people):
    s = await studio(people)
    review = await make_review(s, member_ids=[s.maker.id], view_id=await add_view(s))
    links = f"{s.base}/reviews/{review['id']}/links"
    public = people.client()

    viewer = ok(await s.owner.post(links, json={"permissions": ["view"]}), 201)
    token = viewer["token"]
    ok(await public.get(f"/share/{token}"))
    r = await public.post(f"/share/{token}/comments", json={"body": "x", "name": "n"})
    assert r.status_code == 403
    body = {"decision": "approved", "name": "n", "email": "n@example.com"}
    assert (await public.post(f"/share/{token}/decision", json=body)).status_code == 403
    assert (await public.get(f"/share/{token}/archive")).status_code == 403
    assert (await public.get(f"/share/{token}/files/f1.png")).status_code == 404
    listed = ok(await s.owner.get(links))
    assert "token" not in listed[0] and "token_hash" not in listed[0]
    for bad in (["comment"], ["view", "download"]):
        assert (await s.owner.post(links, json={"permissions": bad})).status_code == 422
    described = json.dumps(ok(await public.get(f"/share/{token}")))
    assert "@" not in described

    # An anonymous approver cannot overwrite a listed reviewer by typing their address.
    ok(await s.maker.post(f"{s.base}/reviews/{review['id']}/decision",
                          json={"decision": "approved"}))  # fmt: skip
    review2 = await make_review(s, member_ids=[s.maker.id], policy="all")
    open_link = ok(
        await s.owner.post(
            f"{s.base}/reviews/{review2['id']}/links",
            json={"permissions": ["view", "approve"]},
        ),
        201,
    )["token"]
    r = await public.post(
        f"/share/{open_link}/decision",
        json={"decision": "approved", "name": "Impostor", "email": s.maker.email},
    )
    assert ok(r)["review_status"] == "open"

    locked = ok(
        await s.owner.post(links, json={"permissions": ["view"], "passcode": "sesame-42"}), 201
    )["token"]
    r = await public.get(f"/share/{locked}")
    assert r.status_code == 401 and r.json()["error"]["code"] == "passcode_required"
    ok(await public.get(f"/share/{locked}", headers={"X-Share-Passcode": "sesame-42"}))
    for _ in range(5):
        r = await public.get(f"/share/{locked}", headers={"X-Share-Passcode": "wrong-one"})
        assert r.status_code == 401
    r = await public.get(f"/share/{locked}", headers={"X-Share-Passcode": "sesame-42"})
    assert r.status_code == 429 and r.headers["retry-after"]

    unknown = await public.get("/share/nope")
    ok_link = ok(await s.owner.post(links, json={"permissions": ["view"]}), 201)
    async with app_engine(people).begin() as conn:
        await conn.execute(
            text("UPDATE share_links SET expires_at = now() - interval '1 second' WHERE id = :i"),
            {"i": ok_link["id"]},
        )
    expired = await public.get(f"/share/{ok_link['token']}")
    r = await s.owner.delete(f"{s.base}/share-links/{viewer['id']}")
    assert r.status_code == 204
    revoked = await public.get(f"/share/{token}")
    for response in (unknown, expired, revoked):
        assert response.status_code == 404
        assert response.json()["error"]["message"] == unknown.json()["error"]["message"]
        assert response.headers["referrer-policy"] == "no-referrer"


def app_engine(people):
    return people.app.state.engine


async def test_cross_tenant_and_cross_client_attacks(people):
    a = await studio(people, "acme")
    e = await studio(people, "evil", (9, 8, 7))
    job = await make_job(a)
    task = ok(await a.owner.post(f"{a.base}/jobs/{job['id']}/tasks", json={"title": "t"}), 201)
    note = ok(await a.owner.post(f"{a.base}/jobs/{job['id']}/comments", json={"body": "c"}), 201)
    request = ok(
        await a.guest.post(f"{a.base}/requests", json={"workspace_id": a.ws, "title": "r"}), 201
    )
    attachment = ok(
        await a.guest.post(
            f"{a.base}/requests/{request['id']}/attachments", files=file_part(png())
        ),
        201,
    )
    review = await make_review(a, member_ids=[a.maker.id])
    comment = ok(
        await a.owner.post(f"{a.base}/reviews/{review['id']}/comments", json={"body": "c"}), 201
    )
    link = ok(
        await a.owner.post(
            f"{a.base}/reviews/{review['id']}/links", json={"permissions": ["view"]}
        ),
        201,
    )
    delivery, item = await make_delivery(a)
    template = ok(await a.owner.post(f"{a.base}/brief-templates", json={"name": "T"}), 201)
    preset = ok(
        await a.owner.post(f"{a.base}/export-presets", json={"kind": "export", "name": "P"}), 201
    )
    procedure = ok(
        await a.owner.post(
            f"{a.base}/procedures",
            json={"workspace_id": a.ws, "name": "p", "title_template": "w"},
        ),
        201,
    )
    j, rq, rv, d = job["id"], request["id"], review["id"], delivery

    def attacks(base):
        return [
            ("get", f"{base}/jobs/{j}", None),
            ("patch", f"{base}/jobs/{j}", {"version": 1, "title": "x"}),
            ("post", f"{base}/jobs/{j}/transition", {"to": "cancelled"}),
            ("post", f"{base}/jobs/{j}/project", {}),
            ("get", f"{base}/jobs/{j}/brief", None),
            ("put", f"{base}/jobs/{j}/brief", {}),
            ("get", f"{base}/jobs/{j}/tasks", None),
            ("post", f"{base}/jobs/{j}/tasks", {"title": "x"}),
            ("patch", f"{base}/jobs/{j}/tasks/{task['id']}", {"done": True}),
            ("delete", f"{base}/jobs/{j}/tasks/{task['id']}", None),
            ("get", f"{base}/jobs/{j}/comments", None),
            ("post", f"{base}/jobs/{j}/comments", {"body": "x"}),
            ("patch", f"{base}/jobs/{j}/comments/{note['id']}", {"body": "x"}),
            ("delete", f"{base}/jobs/{j}/comments/{note['id']}", None),
            ("get", f"{base}/requests/{rq}", None),
            ("patch", f"{base}/requests/{rq}", {"title": "x"}),
            ("post", f"{base}/requests/{rq}/withdraw", None),
            ("post", f"{base}/requests/{rq}/decline", {"reason": "x"}),
            ("post", f"{base}/requests/{rq}/accept", None),
            ("get", f"{base}/requests/{rq}/brief", None),
            ("put", f"{base}/requests/{rq}/brief", {}),
            ("get", f"{base}/requests/{rq}/attachments", None),
            ("get", f"{base}/requests/{rq}/attachments/{attachment['id']}", None),
            ("get", f"{base}/reviews/{rv}", None),
            ("get", f"{base}/reviews/{rv}/document", None),
            ("post", f"{base}/reviews/{rv}/rounds", {}),
            ("post", f"{base}/reviews/{rv}/cancel", None),
            ("post", f"{base}/reviews/{rv}/decision", {"decision": "approved"}),
            ("get", f"{base}/reviews/{rv}/comments", None),
            ("post", f"{base}/reviews/{rv}/comments", {"body": "x"}),
            ("patch", f"{base}/reviews/{rv}/comments/{comment['id']}", {"body": "x"}),
            ("delete", f"{base}/reviews/{rv}/comments/{comment['id']}", None),
            ("post", f"{base}/reviews/{rv}/comments/{comment['id']}/resolve",
             {"resolved": True}),
            ("get", f"{base}/reviews/{rv}/links", None),
            ("post", f"{base}/reviews/{rv}/links", {"permissions": ["view"]}),
            ("delete", f"{base}/share-links/{link['id']}", None),
            ("get", f"{base}/deliveries/{d}", None),
            ("patch", f"{base}/deliveries/{d}", {"title": "x"}),
            ("delete", f"{base}/deliveries/{d}", None),
            ("delete", f"{base}/deliveries/{d}/items/{item['id']}", None),
            ("get", f"{base}/deliveries/{d}/items/{item['id']}/download", None),
            ("get", f"{base}/deliveries/{d}/archive", None),
            ("post", f"{base}/deliveries/{d}/ready", None),
            ("post", f"{base}/deliveries/{d}/send", {}),
            ("get", f"{base}/deliveries/{d}/links", None),
            ("put", f"{base}/brief-templates/{template['id']}", {"name": "x"}),
            ("delete", f"{base}/brief-templates/{template['id']}", None),
            ("put", f"{base}/export-presets/{preset['id']}", {"kind": "export", "name": "x"}),
            ("delete", f"{base}/export-presets/{preset['id']}", None),
            ("put", f"{base}/procedures/{procedure['id']}",
             {"workspace_id": e.ws, "name": "x", "title_template": "x"}),
            ("delete", f"{base}/procedures/{procedure['id']}", None),
            ("post", f"{base}/procedures/{procedure['id']}/run", None),
        ]  # fmt: skip

    async def refused(actor, base, statuses):
        for method, url, body in attacks(base):
            call = getattr(actor, method)
            r = await (call(url, json=body) if body is not None else call(url))
            assert r.status_code in statuses, f"{method} {url}: {r.status_code} {r.text}"

    # Another tenant, through either organisation.
    await refused(e.owner, a.base, {404})
    await refused(e.owner, e.base, {404})
    # A guest of another client in the same agency.
    ws2 = ok(await a.owner.post(f"{a.base}/workspaces", json={"name": "other"}), 201)["id"]
    from tests.integration.biz import join

    other = await join(a.owner, a.org, await people.make("other-guest"), "guest", [ws2], "comment")
    await refused(other, a.base, {403, 404})
    # Foreign ids inside bodies.
    for method, url, body in [
        ("post", f"{e.base}/jobs", {"workspace_id": a.ws, "title": "x"}),
        ("post", f"{e.base}/jobs",
         {"workspace_id": e.ws, "title": "x", "project_id": a.project["id"]}),
        ("post", f"{e.base}/jobs",
         {"workspace_id": e.ws, "title": "x", "assignee_ids": [a.maker.id]}),
        ("post", f"{e.base}/requests", {"workspace_id": a.ws, "title": "x"}),
        ("post", f"{e.base}/reviews", {"project_id": a.project["id"], "title": "x"}),
        ("post", f"{e.base}/reviews",
         {"project_id": e.project["id"], "job_id": j, "title": "x"}),
        ("post", f"{e.base}/reviews",
         {"project_id": e.project["id"], "title": "x", "member_ids": [a.maker.id]}),
        ("post", f"{e.base}/deliveries", {"workspace_id": a.ws, "title": "x"}),
        ("post", f"{e.base}/deliveries", {"workspace_id": e.ws, "title": "x", "job_id": j}),
    ]:  # fmt: skip
        r = await getattr(e.owner, method)(url, json=body)
        assert r.status_code == 404, f"{url} {body}: {r.status_code} {r.text}"
    mine, _ = await make_delivery(e)
    for fields in ({"project_id": a.project["id"]}, {"review_id": rv}):
        r = await e.owner.post(
            f"{e.base}/deliveries/{mine}/items", files=file_part(png()), data=fields
        )
        assert r.status_code == 404, r.text
    # Nothing leaks through lists or search.
    for url in ("jobs", "requests", "reviews", "deliveries", "procedures"):
        result = ok(await e.owner.get(f"{e.base}/{url}"))
        rows = result["items"] if isinstance(result, dict) else result
        assert not {r["id"] for r in rows} & {j, rq, rv, d, procedure["id"]}
    assert ok(await e.owner.get(f"{e.base}/search?q=Banner")) == []
    assert ok(await a.owner.get(f"{a.base}/search?q=Banner&types=job"))[0]["id"] == j
    assert {h["type"] for h in ok(await a.guest.get(f"{a.base}/search?q=r"))} <= {
        "project",
        "request",
        "resource",
    }


async def test_production_is_hidden_from_guests(people):
    s = await studio(people)
    job = await make_job(s)
    for url in ("jobs", "workload", f"jobs/{job['id']}", "deliveries", "export-presets"):
        assert (await s.guest.get(f"{s.base}/{url}")).status_code == 403, url


async def test_tasks_mentions_workload_and_preferences(people):
    s = await studio(people)
    job = await make_job(s, due_date="2020-01-01", assignee_ids=[s.maker.id])
    url = f"{s.base}/jobs/{job['id']}"
    task = ok(
        await s.owner.post(f"{url}/tasks", json={"title": "cut", "assignee_id": s.maker.id}), 201
    )
    comment = ok(
        await s.owner.post(
            f"{url}/comments", json={"body": "hi", "mentions": [s.maker.id, s.guest.id]}
        ),
        201,
    )
    assert comment["mentions"] == [s.maker.id]
    load = {m["display_name"]: m for m in ok(await s.owner.get(f"{s.base}/workload"))}
    mine = load["maker-acme"]
    assert (mine["open_jobs"], mine["open_tasks"], mine["overdue_jobs"]) == (1, 1, 1)
    assert ok(await s.maker.patch(f"{url}/tasks/{task['id']}", json={"done": True}))["done_at"]
    assert ok(await s.owner.get(url))["tasks_done"] == 1
    kinds = {n["kind"] for n in ok(await s.maker.get("/notifications"))["items"]}
    assert {"job.assigned", "task.assigned", "mention"} <= kinds
    prefs = ok(await s.maker.put("/notifications/preferences",
                                 json={"mention": {"in_app": False}}))  # fmt: skip
    assert prefs["mention"]["in_app"] is False
    before = len(ok(await s.maker.get("/notifications?limit=100"))["items"])
    ok(await s.owner.post(f"{url}/comments", json={"body": "x", "mentions": [s.maker.id]}), 201)
    assert len(ok(await s.maker.get("/notifications?limit=100"))["items"]) == before


async def test_job_list_sorting_pagination_and_versions(people):
    s = await studio(people)
    for index in range(3):
        await make_job(s, title=f"J{index}", due_date=f"2030-01-0{3 - index}")
    await make_job(s, title="J3")
    for sort, expected in (
        ("created", ["J3", "J2", "J1", "J0"]),
        ("board", ["J0", "J1", "J2", "J3"]),
        ("due", ["J2", "J1", "J0", "J3"]),
    ):
        seen, cursor = [], ""
        while cursor is not None:
            query = f"sort={sort}&limit=3" + (f"&cursor={cursor}" if cursor else "")
            result = ok(await s.owner.get(f"{s.base}/jobs?{query}"))
            seen += [j["title"] for j in result["items"]]
            cursor = result["next_cursor"]
        assert seen == expected, sort
    assert (await s.owner.get(f"{s.base}/jobs?cursor=junk")).status_code == 400
    job = ok(await s.owner.get(f"{s.base}/jobs?q=J0"))["items"][0]
    url = f"{s.base}/jobs/{job['id']}"
    ok(await s.owner.patch(url, json={"version": 1, "title": "new"}))
    r = await s.owner.patch(url, json={"version": 1, "title": "stale"})
    assert r.status_code == 409 and r.json()["error"]["details"]["current_version"] == 2
    r = await s.owner.post(f"{url}/transition", json={"to": "approved"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "illegal_transition"


async def test_scheduled_procedure_runs_once_even_after_downtime(people, app):
    s = await studio(people)
    start = (datetime.now(UTC) + timedelta(days=1)).replace(tzinfo=None, microsecond=0)
    procedure = ok(
        await s.owner.post(
            f"{s.base}/procedures",
            json={
                "workspace_id": s.ws,
                "name": "weekly",
                "title_template": "Report {date}",
                "recurrence": "daily",
                "timezone": "Europe/London",
                "start": start.isoformat(),
                "assignee_ids": [s.maker.id],
                "tasks": [{"title": "write", "assignee_id": s.maker.id, "due_offset_days": 1}],
                "brief": BRIEF,
            },
        ),
        201,
    )
    assert procedure["next_run_at"]
    later = datetime.now(UTC) + timedelta(days=10)
    factory = app.state.session_factory
    import asyncio

    await asyncio.gather(*(periodic.tick(app.state.settings, factory, later) for _ in range(4)))
    await periodic.tick(app.state.settings, factory, later)
    jobs = ok(await s.owner.get(f"{s.base}/jobs?q=Report"))["items"]
    assert len(jobs) == 1 and jobs[0]["tasks_total"] == 1
    assert ok(await s.owner.get(f"{s.base}/jobs/{jobs[0]['id']}/brief"))["content"]["objective"]
    manual = ok(await s.maker.post(f"{s.base}/procedures/{procedure['id']}/run"), 201)
    assert manual["assignee_ids"] == [s.maker.id]


async def test_due_soon_is_sent_once(people, app):
    s = await studio(people)
    await make_job(s, due_date=str(datetime.now(UTC).date()), assignee_ids=[s.maker.id])
    for _ in range(2):
        await periodic.tick(app.state.settings, app.state.session_factory)
    kinds = [n["kind"] for n in ok(await s.maker.get("/notifications"))["items"]]
    assert kinds.count("due_soon") == 1


async def test_delivery_formats_and_safe_names(people):
    s = await studio(people)
    delivery = ok(
        await s.owner.post(
            f"{s.base}/deliveries",
            json={
                "workspace_id": s.ws,
                "title": "d",
                "naming_pattern": "{name}.{ext}",
                "folder_pattern": "../{client}/./{format}",
            },
        ),
        201,
    )["id"]
    url = f"{s.base}/deliveries/{delivery}/items"

    def zipped(*names):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as archive:
            for name in names:
                archive.writestr(name, '{"format": "rune-package", "version": 1}')
        return out.getvalue()

    for data, filename, expected in [
        (zipped("a"), "a.zip", "zip"),
        (zipped("manifest.json", "document.json"), "site.rune", "rune"),
        (b"<!doctype html><svg></svg>", "p.html", "html"),
        (png(), "../../evil.png", "png"),
    ]:
        item = ok(await s.owner.post(url, files=file_part(data, filename)), 201)
        assert item["format"] == expected
    for name in ("con", "Same", "same", "../x"):
        ok(await s.owner.post(url, files=file_part(png()), data={"name": name}), 201)
    r = await s.owner.post(url, files=file_part(b"MZ\x90\x00binary", "x.exe"))
    assert r.status_code in (415, 422), r.text
    assert (await s.owner.post(url, files=file_part(b"PK\x03\x04junk"))).status_code == 422
    ready = ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    paths = [i["path"] for i in ready["items"]]
    assert len({p.casefold() for p in paths}) == len(paths)
    assert not any(".." in p or p.startswith("/") or "\\" in p for p in paths), paths
    r = await s.owner.post(
        f"{s.base}/deliveries",
        json={"workspace_id": s.ws, "title": "d", "naming_pattern": "{secret}"},
    )
    assert r.status_code == 422

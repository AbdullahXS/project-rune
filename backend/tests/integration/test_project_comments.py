"""Comments between colleagues in a project, and who changed a project last."""

from datetime import timedelta

import pytest

from app.services import version_keeper
from tests.integration.biz import (
    join,
    make_org,
    make_project,
    make_workspace,
    ok,
    run_jobs,
    save,
)
from tests.integration.test_account import mails
from tests.integration.test_live import base_url, listening, net  # noqa: F401

pytestmark = pytest.mark.integration


async def _studio(people, name: str = "olive"):
    owner = await people.make(name)
    org = await make_org(owner, f"{name} studio")
    ws = await make_workspace(owner, org, "Ours")
    project = await make_project(owner, org, ws, "Poster")
    return owner, org, ws, f"/projects/{project['id']}/comments", project


async def _notices(actor) -> list[dict]:
    return ok(await actor.get("/notifications"))["items"]


async def test_a_thread_on_an_element_with_a_mention(app, people):
    owner, org, _, url, project = await _studio(people)
    mia = await join(owner, org, await people.make("mia"), "creator")
    ned = await join(owner, org, await people.make("ned"), "creator")
    first = ok(
        await owner.post(
            url,
            json={
                "body": " @mia is this blue right? ",
                "mentions": [mia.id, mia.id],
                "page_id": "pg_one",
                "node_id": "n_title",
            },
        ),
        201,
    )
    assert first["body"] == "@mia is this blue right?"
    assert (first["mentions"], first["author_name"]) == ([mia.id], "olive")
    [notice] = await _notices(mia)
    assert (notice["kind"], notice["object_type"]) == ("mention", "comment")
    assert (notice["title"], notice["object_id"]) == ("olive mentioned you in Poster", first["id"])
    assert await _notices(ned) == []
    # Where the notice leads.
    found = ok(await mia.get(f"/orgs/{org}/project-comments/{notice['object_id']}"))
    assert (found["project_id"], found["page_id"], found["node_id"]) == (
        project["id"],
        "pg_one",
        "n_title",
    )

    ok(await mia.post(f"{url}/{first['id']}/resolve"))
    answer = ok(
        await mia.post(url, json={"body": "No", "parent_id": first["id"], "page_id": "pg_else"}),
        201,
    )
    assert answer["page_id"] is None
    assert [n["title"] for n in await _notices(owner) if n["object_type"] == "comment"] == [
        "mia answered in Poster"
    ]
    talk = ok(await ned.get(url))
    assert talk["org_id"] == org
    assert talk["can_comment"] and not talk["can_manage"]
    assert [p["name"] for p in talk["people"]] == ["mia", "ned", "olive"]
    # An answer opens it again.
    assert [(c["body"], c["resolved_at"]) for c in talk["comments"]] == [
        ("@mia is this blue right?", None),
        ("No", None),
    ]
    # An answer to an answer, and one from another project, have no place.
    assert (await ned.post(url, json={"body": "x", "parent_id": answer["id"]})).status_code == 404
    assert (await ned.post(f"{url}/{answer['id']}/resolve")).status_code == 404
    feed = ok(await ned.get(f"/orgs/{org}/activity"))["items"]
    assert [a["verb"] for a in feed].count("project.commented") == 2


async def test_only_ones_own_words_can_be_changed(people):
    owner, org, _, url, _ = await _studio(people)
    mia = await join(owner, org, await people.make("mia"), "creator")
    ned = await join(owner, org, await people.make("ned"), "creator")
    first = ok(await mia.post(url, json={"body": "One"}), 201)
    ok(await ned.post(url, json={"body": "Two", "parent_id": first["id"]}), 201)
    one = f"{url}/{first['id']}"
    assert (await owner.patch(one, json={"body": "Mine"})).status_code == 403
    assert (await ned.delete(one)).status_code == 403
    edited = ok(await mia.patch(one, json={"body": "Uno @ned", "mentions": [ned.id]}))
    assert edited["edited_at"]
    assert [n["kind"] for n in await _notices(ned)] == ["mention"]
    ok(await mia.patch(one, json={"body": "Uno, @ned", "mentions": [ned.id]}))
    assert len(await _notices(ned)) == 1, "told once"
    # A manager may remove; the place stays while there is an answer.
    ok(await owner.delete(one), 204)
    comments = ok(await mia.get(url))["comments"]
    assert [(c["body"], bool(c["deleted_at"])) for c in comments] == [("", True), ("Two", False)]
    ok(await ned.delete(f"{url}/{comments[1]['id']}"), 204)
    assert ok(await mia.get(url))["comments"] == []


async def test_who_gets_nothing(people):
    owner, org, ws, url, project = await _studio(people)
    stranger, *_ = await _studio(people, "eve")
    guest = await join(owner, org, await people.make("gast"), "guest", [ws], "edit")
    viewer = await join(owner, org, await people.make("vera"), "viewer")
    comment = ok(await owner.post(url, json={"body": "Secret"}), 201)
    single = f"/orgs/{org}/project-comments/{comment['id']}"
    calls = [
        ("get", url, None),
        ("get", single, None),
        ("post", url, {"body": "x"}),
        ("patch", f"{url}/{comment['id']}", {"body": "x"}),
        ("post", f"{url}/{comment['id']}/resolve", None),
        ("post", f"{url}/{comment['id']}/reopen", None),
        ("delete", f"{url}/{comment['id']}", None),
    ]

    async def answers(actor) -> list[int]:
        out = []
        for method, path, body in calls:
            r = await getattr(actor, method)(path, **({"json": body} if body else {}))
            assert "Secret" not in r.text or r.status_code == 200
            out.append(r.status_code)
        return out

    assert await answers(stranger) == [404] * 7
    assert await answers(guest) == [403] * 7
    # A client learns neither from the feed nor from the list who works here.
    feed = ok(await guest.get(f"/orgs/{org}/activity"))["items"]
    assert "project.commented" not in [a["verb"] for a in feed]
    [seen] = ok(await guest.get(f"/orgs/{org}/projects"))["items"]
    assert seen["changed_by_name"] is None
    # Somebody who may only look reads, and does not write.
    assert await answers(viewer) == [200, 200, 403, 403, 403, 403, 403]
    assert ok(await viewer.get(url))["can_comment"] is False
    # Of a workspace one was not let into there is nothing at all.
    ok(await owner.patch(f"/orgs/{org}/workspaces/{ws}", json={"restricted": True}))
    assert await answers(viewer) == [404] * 7
    # Neither guests, strangers nor the shut out can be named.
    named = [guest.id, stranger.id, viewer.id]
    again = ok(await owner.post(url, json={"body": "x", "mentions": named}), 201)
    assert again["mentions"] == []
    assert [p["name"] for p in ok(await owner.get(url))["people"]] == ["olive"]
    for person in (guest, stranger, viewer):
        assert "mention" not in [n["kind"] for n in await _notices(person)]
    # Another organisation's comment under one's own address.
    eves = ok(await stranger.get("/orgs"))[0]["id"]
    r = await stranger.get(f"/orgs/{eves}/project-comments/{comment['id']}")
    assert r.status_code == 404
    assert project["org_id"] == org


async def test_a_personal_project_has_nobody_to_talk_to(people):
    owner = await people.make("olive")
    project = ok(await owner.post("/projects", json={"name": "Mine"}), 201)
    url = f"/projects/{project['id']}/comments"
    assert ok(await owner.get(url))["org_id"] is None
    r = await owner.post(url, json={"body": "x"})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "personal_project")


async def test_open_editors_hear_of_a_comment_and_clients_do_not(net):  # noqa: F811
    owner, org, ws, url, project = await _studio(net)
    mia = await join(owner, org, await net.make("mia"), "creator")
    guest = await join(owner, org, await net.make("gast"), "guest", [ws], "edit")
    async with listening(mia) as hers, listening(guest) as theirs:
        ok(await owner.post(url, json={"body": "x"}), 201)
        event = await hers.next("comments")
        assert (event["object_type"], event["object_id"]) == ("comment", project["id"])
        assert await theirs.quiet() == []


async def test_a_mention_by_email_leads_to_the_comment(app, people):
    owner, org, _, url, _ = await _studio(people)
    mia = await join(owner, org, await people.make("mia"), "creator")
    comment = ok(await owner.post(url, json={"body": "@mia", "mentions": [mia.id]}), 201)
    await run_jobs(app)
    assert any(f"#/b/{org}/comment/{comment['id']}" in mail for mail in mails(app, mia.email))


async def test_who_changed_it_last_and_whose_version_it_is(app, people, monkeypatch):
    owner, org, _, _, project = await _studio(people)
    mia = await join(owner, org, await people.make("mia"), "creator")

    async def last() -> str | None:
        return ok(await owner.get(f"/orgs/{org}/projects"))["items"][0]["changed_by_name"]

    assert await last() == "olive"
    monkeypatch.setattr(version_keeper, "EVERY", timedelta(0))
    ok(await save(mia, project, project["document"]))
    assert await last() == "mia"
    # Olive's save makes the server keep what Mia had left, and says so.
    ok(await save(owner, project, project["document"]))
    assert await last() == "olive"
    versions = ok(await owner.get(f"/projects/{project['id']}/snapshots"))
    assert [(v["revision"], v["author"]) for v in versions] == [(2, "mia"), (1, "olive")]
    ok(await mia.patch(f"/projects/{project['id']}", json={"name": "New"}))
    assert await last() == "mia"

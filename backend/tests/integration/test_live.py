"""Live updates and presence over a real server: a buffered test client cannot stream."""

import asyncio
import contextlib
import json
import uuid
from contextlib import asynccontextmanager
from datetime import timedelta

import asyncpg
import httpx
import pytest
import uvicorn

from app.api.routes import live as live_route
from app.services import live, presence_service
from tests.integration.biz import Actor, People, join, make_workspace, ok
from tests.integration.conftest import CSRF, PASSWORD
from tests.integration.prod import make_delivery, make_review, studio


@pytest.fixture
async def base_url(app):
    server = uvicorn.Server(
        uvicorn.Config(
            app, port=0, lifespan="off", log_level="warning", timeout_graceful_shutdown=1
        )
    )
    task = asyncio.create_task(server.serve())
    while not server.started:  # noqa: ASYNC110 - uvicorn has no event to wait for
        await asyncio.sleep(0.02)
    yield f"http://127.0.0.1:{server.servers[0].sockets[0].getsockname()[1]}"
    await app.state.live.close()
    server.should_exit = True
    await task


class NetworkPeople(People):
    def __init__(self, app, base_url: str) -> None:
        super().__init__(app)
        self.base_url = base_url

    def client(self) -> httpx.AsyncClient:
        client = httpx.AsyncClient(base_url=self.base_url, follow_redirects=True, timeout=20)
        self.clients.append(client)
        return client


@pytest.fixture
async def net(app, base_url):
    people = NetworkPeople(app, base_url)
    yield people
    await people.close()


class Feed:
    def __init__(self) -> None:
        self.events: asyncio.Queue[dict] = asyncio.Queue()
        self.ended = asyncio.Event()

    async def next(self, topic: str | None = None, within: float = 2.0) -> dict:
        async with asyncio.timeout(within):
            while True:
                event = await self.events.get()
                if topic is None or event["topic"] == topic:
                    return event

    async def quiet(self, seconds: float = 0.7) -> list[dict]:
        await asyncio.sleep(seconds)
        got = []
        while not self.events.empty():
            got.append(self.events.get_nowait())
        return [e for e in got if e["topic"] != "beat"]


@asynccontextmanager
async def listening(actor: Actor):
    feed = Feed()

    async def read() -> None:
        try:
            async with actor.client.stream("GET", "/live") as response:
                assert response.status_code == 200
                assert response.headers["content-type"].startswith("text/event-stream")
                async for line in response.aiter_lines():
                    if line.startswith("data: "):
                        feed.events.put_nowait(json.loads(line[6:]))
        finally:
            feed.ended.set()

    task = asyncio.create_task(read())
    try:
        assert (await feed.next(within=10))["topic"] == "ready"
        yield feed
    finally:
        task.cancel()  # a stream the server ended has finished already
        with contextlib.suppress(asyncio.CancelledError):
            await task


async def test_the_stream_needs_a_session(net):
    assert (await net.client().get("/live")).status_code == 401


async def test_a_client_comment_arrives_and_strangers_hear_nothing(app, net):
    s = await studio(net)
    other = await studio(net, "other")
    # A member of the same organisation who was not let into the workspace.
    ok(
        await s.owner.patch(f"{s.base}/workspaces/{s.ws}", json={"restricted": True}),
    )
    outsider = await join(s.owner, s.org, await net.make("outsider"), "creator")
    review = await make_review(s)
    token = ok(
        await s.owner.post(
            f"{s.base}/reviews/{review['id']}/links",
            json={"permissions": ["view", "comment"]},
        ),
        201,
    )["token"]
    async with (
        listening(s.owner) as owner,
        listening(other.owner) as stranger,
        listening(outsider) as shut_out,
    ):
        ok(
            await net.client().post(
                f"/share/{token}/comments", json={"body": "Bigger", "name": "Cleo"}
            ),
            201,
        )
        event = await owner.next("activity")
        assert event == {
            "topic": "activity",
            "org_id": s.org,
            "object_type": "review",
            "object_id": review["id"],
        }
        assert await stranger.quiet() == []
        assert await shut_out.quiet(0.1) == []
    for _ in range(50):
        if not app.state.live.streams:
            break
        await asyncio.sleep(0.05)
    assert not app.state.live.streams, "closed streams are let go"


async def test_guests_hear_of_their_reviews_but_not_internal_talk_or_deliveries(net):
    s = await studio(net)
    review = await make_review(s)
    url = f"{s.base}/reviews/{review['id']}/comments"
    async with listening(s.guest) as guest, listening(s.maker) as maker:
        ok(await s.owner.post(url, json={"body": "Between us", "internal": True}), 201)
        assert (await maker.next("activity"))["object_id"] == review["id"]
        assert await guest.quiet() == []
        ok(await s.owner.post(url, json={"body": "For all"}), 201)
        assert (await guest.next("activity"))["object_id"] == review["id"]
        await make_delivery(s)
        assert (await maker.next("activity"))["object_type"] in ("delivery", "review")
        assert not [e for e in await guest.quiet() if e.get("object_type") == "delivery"]


async def test_notifications_reach_only_their_recipient(net):
    s = await studio(net)
    async with listening(s.maker) as maker, listening(s.owner) as owner:
        await make_review(s, member_ids=[s.maker.id])
        assert await maker.next("notifications") == {
            "topic": "notifications",
            "org_id": None,
            "object_type": None,
            "object_id": None,
        }
        assert not [e for e in await owner.quiet() if e["topic"] == "notifications"]


async def test_a_saved_document_is_announced_and_access_ends_at_once(net):
    s = await studio(net)
    async with listening(s.maker) as maker:
        current = ok(await s.owner.get(f"/projects/{s.project['id']}"))
        ok(
            await s.owner.put(
                f"/projects/{s.project['id']}/document",
                json={"base_revision": current["revision"], "document": current["document"]},
            )
        )
        event = await maker.next("project")
        assert event["object_id"] == s.project["id"]
        assert event["revision"] == current["revision"] + 1
        ok(await s.owner.delete(f"{s.base}/members/{s.maker.id}"), 204)
        await maker.quiet(0.3)
        await make_review(s)
        assert await maker.quiet() == []


async def test_signing_out_ends_the_stream(net, monkeypatch):
    monkeypatch.setattr(live_route, "BEAT_SECONDS", 0.2)
    person = await net.make("leaver")
    async with listening(person) as feed:
        assert (await feed.next("beat"))["topic"] == "beat"
        again = net.client()
        r = await again.post("/auth/login", json={"email": person.email, "password": PASSWORD})
        assert r.status_code == 200
        ok(await again.delete("/auth/sessions", headers=CSRF), 204)
        async with asyncio.timeout(3):
            await feed.ended.wait()


def presence(
    actor: Actor,
    project: str,
    tab: str,
    page: str = "p_example000001",
    selected: list[str] | None = None,
):
    body = {"tab_id": tab, "page_id": page, "selected": selected or []}
    return actor.put(f"/projects/{project}/presence", json=body)


async def test_who_is_here(net, monkeypatch):
    s = await studio(net)
    outsider = await net.make("nobody")
    pid = s.project["id"]
    assert ok(await presence(s.owner, pid, "owner-tab-1"))["people"] == []
    async with listening(s.owner) as owner:
        seen = ok(await presence(s.maker, pid, "maker-tab-1"))["people"]
        assert [p["name"] for p in seen] == ["owner-acme"]
        assert (await owner.next("presence"))["object_id"] == pid
        here = ok(await presence(s.owner, pid, "owner-tab-1"))["people"]
        assert here == [
            {
                "user_id": s.maker.id,
                "name": "maker-acme",
                "pages": [{"page_id": "p_example000001", "can_edit": True, "selected": []}],
            }
        ]
        # What somebody picks is told at once, and only so much of it.
        ok(await presence(s.maker, pid, "maker-tab-1", selected=["n_example000001"]))
        assert (await owner.next("presence"))["object_id"] == pid
        here = ok(await presence(s.owner, pid, "owner-tab-1"))["people"]
        assert here[0]["pages"][0]["selected"] == ["n_example000001"]
        many = await presence(s.maker, pid, "maker-tab-1", selected=["n"] * 51)
        assert many.status_code == 422
        # A comment-only guest is named, but cannot be in anyone's way. The guest is told that
        # somebody is there, not who, as in the history.
        seen = ok(await presence(s.guest, pid, "guest-tab-1"))["people"]
        assert {p["name"] for p in seen} == {"Member"}
        assert all(page["selected"] == [] for p in seen for page in p["pages"])
        people = ok(await presence(s.owner, pid, "owner-tab-1"))["people"]
        assert next(p for p in people if p["name"] == "guest-acme")["pages"][0]["can_edit"] is False
        assert (await presence(outsider, pid, "outsider-tab")).status_code == 404
        assert (await outsider.delete(f"/projects/{pid}/presence/maker-tab-1")).status_code == 404
        # Closing a tab says so; one that could not say so falls out on its own.
        ok(await s.maker.delete(f"/projects/{pid}/presence/maker-tab-1"), 204)
        names = [p["name"] for p in ok(await presence(s.owner, pid, "owner-tab-1"))["people"]]
        assert names == ["guest-acme"]
        monkeypatch.setattr(presence_service, "TTL", timedelta(seconds=0.5))
        await asyncio.sleep(0.7)
        assert ok(await presence(s.owner, pid, "owner-tab-1"))["people"] == []
    assert presence_service.TTL.total_seconds() + 8 <= 30


async def test_a_personal_project_has_no_one_else(net):
    person = await net.make("solo")
    project = ok(await person.post("/projects", json={"name": "Mine", "kind": "website"}), 201)
    assert ok(await presence(person, project["id"], "solo-tab-1"))["people"] == []


async def test_a_guest_hears_nothing_of_other_workspaces(net):
    s = await studio(net)
    ws = await make_workspace(s.owner, s.org, "Quiet")
    async with listening(s.guest) as guest, listening(s.owner) as owner:
        ok(await s.owner.post(f"{s.base}/projects", json={"name": "N", "workspace_id": ws}), 201)
        assert (await owner.next("activity"))["object_type"] == "project"
        assert await guest.quiet() == []


async def test_a_pooler_that_swallows_events_does_not_count_as_live(app, monkeypatch):
    async def accepts_and_forgets(*_):
        pass

    monkeypatch.setattr(asyncpg.Connection, "add_listener", accepts_and_forgets)
    monkeypatch.setattr(live, "PROOF_SECONDS", 0.2)
    hub = app.state.live
    with pytest.raises(TimeoutError):
        await hub.open(uuid.uuid4(), None)
    # The browser gets no stream and keeps its timers.
    assert not hub.streams

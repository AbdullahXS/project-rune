"""Licences of what is in a delivered file: asked about before sending, and told in time."""

import copy
from datetime import UTC, datetime, timedelta

from app.services import periodic
from tests.integration.biz import ok, png, save
from tests.integration.prod import Studio, studio
from tests.integration.test_record_more import CREDIT, PICTURE, add, document, draft, place

CLEO = {"name": "Cleo", "email": "cleo@example.com"}


def day(days: int) -> str:
    return str(datetime.now(UTC).date() + timedelta(days=days))


async def credit(s: Studio, value: dict | None) -> None:
    doc = copy.deepcopy(await document(s))
    doc["assets"][PICTURE].pop("credit", None)
    if value is not None:
        doc["assets"][PICTURE]["credit"] = value
    ok(await save(s.owner, s.project, doc))


async def ready(s: Studio, title: str = "Poster") -> str:
    """A delivery of one file made from the design, and one that came from elsewhere."""
    page = (await document(s))["pageOrder"][0]
    delivery = await draft(s, title)
    await add(s, delivery, png(), project_id=s.project["id"], page_id=page, export="png")
    await add(s, delivery, png((5, 5, 5)), name="Loose")
    ok(await s.owner.post(f"{s.base}/deliveries/{delivery}/ready"))
    return delivery


async def found(s: Studio, delivery: str) -> list[tuple[str, str | None]]:
    items = ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))["items"]
    return [(f["kind"], f["until"]) for i in items for f in i["licences"] if f["name"] == "img"]


async def send(s: Studio, delivery: str, reason: str = ""):
    return await s.owner.post(
        f"{s.base}/deliveries/{delivery}/send",
        json={"recipients": [CLEO], "override_reason": reason},
    )


async def test_an_open_licence_needs_a_reason(people, monkeypatch):
    from app.services import delivery_service

    async def approved(*_):
        return []

    # Only the licences count here; what is not approved has tests of its own.
    monkeypatch.setattr(delivery_service, "unapproved", approved)
    s = await studio(people)
    await place(s)
    await credit(s, None)
    delivery = await ready(s)
    assert await found(s, delivery) == [("unknown", None)]
    r = await send(s, delivery)
    body = r.json()["error"]
    assert r.status_code == 409 and body["code"] == "open_licences"
    [listed] = body["details"]["items"]
    assert [f["name"] for f in listed["licences"]].count("img") == 1

    # Filled in since the file was made: nobody is asked about what is settled. The body font of a
    # new design is one of the system, which is no file of the project.
    await credit(s, CREDIT)
    assert await found(s, delivery) == []
    await credit(s, {**CREDIT, "until": day(-1)})
    assert await found(s, delivery) == [("ended", day(-1))]
    assert (await send(s, delivery)).status_code == 409
    assert (await send(s, delivery, "   ")).status_code == 409
    sent = ok(await send(s, delivery, "Bought again, papers follow"))
    assert sent["override_reason"] == "Bought again, papers follow"
    events = ok(await s.owner.get(f"{s.base}/deliveries/{delivery}"))["events"]
    kinds = [e["kind"] for e in events]
    assert "licences" in kinds and "override" not in kinds


async def test_the_sender_is_told_before_a_licence_ends_and_only_once(people, app):
    s = await studio(people)
    other = await studio(people, "other")
    await place(s)
    await credit(s, {**CREDIT, "until": day(60)})
    delivery = await ready(s)
    assert await found(s, delivery) == []
    ok(await send(s, delivery, "not approved yet"))
    draft_only = await ready(s, "Never sent")

    async def told(who) -> list[dict]:
        rows = ok(await who.get("/notifications"))["items"]
        return [n for n in rows if n["kind"] == "licence.ending"]

    async def tick(days: int) -> None:
        now = datetime.now(UTC) + timedelta(days=days)
        await periodic.tick(app.state.settings, app.state.session_factory, now)

    await tick(0)
    await tick(29)
    assert await told(s.owner) == []
    await tick(30)
    await tick(31)
    [note] = await told(s.owner)
    assert note["object_id"] == delivery != draft_only and day(60) in note["title"]
    assert await told(other.owner) == [] and await told(s.guest) == []

    # Prolonged: silent until the new end comes near.
    await credit(s, {**CREDIT, "until": day(200)})
    await tick(40)
    assert len(await told(s.owner)) == 1


async def test_a_prolonged_licence_is_not_announced(people, app):
    s = await studio(people)
    await place(s)
    await credit(s, {**CREDIT, "until": day(40)})
    delivery = await ready(s)
    ok(await send(s, delivery, "not approved yet"))
    await credit(s, {**CREDIT, "until": day(100)})
    for days, notes in ((20, 0), (69, 0), (71, 1)):
        now = datetime.now(UTC) + timedelta(days=days)
        await periodic.tick(app.state.settings, app.state.session_factory, now)
        rows = ok(await s.owner.get("/notifications"))["items"]
        assert [n["kind"] for n in rows].count("licence.ending") == notes, days

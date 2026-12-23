"""Simultaneous requests must not duplicate or contradict each other."""

import asyncio

import pytest

from tests.integration.biz import join, ok
from tests.integration.prod import make_job, make_review, studio

pytestmark = pytest.mark.integration


async def test_two_accepts_make_one_job(people):
    s = await studio(people)
    request = ok(
        await s.guest.post(f"{s.base}/requests", json={"workspace_id": s.ws, "title": "r"}), 201
    )
    url = f"{s.base}/requests/{request['id']}/accept"
    first, second = await asyncio.gather(s.owner.post(url), s.maker.post(url))
    assert ok(first)["id"] == ok(second)["id"]
    assert len(ok(await s.owner.get(f"{s.base}/jobs"))["items"]) == 1


async def test_two_transitions_and_two_edits(people):
    s = await studio(people)
    job = await make_job(s)
    url = f"{s.base}/jobs/{job['id']}"
    body = {"to": "in_production"}
    results = await asyncio.gather(
        s.owner.post(f"{url}/transition", json=body),
        s.maker.post(f"{url}/transition", json=body),
    )
    assert sorted(r.status_code for r in results) == [200, 409]
    results = await asyncio.gather(
        s.owner.patch(url, json={"version": 2, "title": "a"}),
        s.maker.patch(url, json={"version": 2, "title": "b"}),
    )
    assert sorted(r.status_code for r in results) == [200, 409]


async def test_simultaneous_decisions_settle_once(people):
    s = await studio(people)
    second = await join(s.owner, s.org, await people.make("second"), "creator", [s.ws], "edit")
    job = await make_job(s, project_id=s.project["id"])
    review = await make_review(s, job_id=job["id"], member_ids=[s.maker.id, second.id])
    url = f"{s.base}/reviews/{review['id']}/decision"
    results = await asyncio.gather(
        s.maker.post(url, json={"decision": "approved"}),
        second.post(url, json={"decision": "approved"}),
    )
    assert [r.status_code for r in results] == [200, 200]
    assert ok(await s.owner.get(f"{s.base}/reviews/{review['id']}"))["status"] == "approved"
    assert ok(await s.owner.get(f"{s.base}/jobs/{job['id']}"))["status"] == "approved"

    review = await make_review(s, job_id=job["id"], member_ids=[s.maker.id, second.id],
                               policy="any")  # fmt: skip
    url = f"{s.base}/reviews/{review['id']}/decision"
    results = await asyncio.gather(
        s.maker.post(url, json={"decision": "approved"}),
        second.post(url, json={"decision": "changes_requested"}),
    )
    assert sorted(r.status_code for r in results) == [200, 409]
    detail = ok(await s.owner.get(f"{s.base}/reviews/{review['id']}"))
    assert len(detail["history"]) == 1
    assert detail["status"] == detail["history"][0]["decision"]

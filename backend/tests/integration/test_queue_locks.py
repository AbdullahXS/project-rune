"""One job, one worker: also when the work takes long, and when a worker ends without a word."""

import asyncio
from datetime import timedelta

import pytest
from sqlalchemy import text

from app.repositories import queue as queue_repo
from app.services import queue

pytestmark = pytest.mark.integration

KIND = "test.long"


@pytest.fixture(autouse=True)
def short_lock(monkeypatch):
    monkeypatch.setattr(queue_repo, "LOCK_TIMEOUT", timedelta(seconds=1))


@pytest.fixture
def handle(monkeypatch):
    return lambda fn: monkeypatch.setitem(queue.HANDLERS, KIND, fn)


async def add(app, **more) -> None:
    async with app.state.session_factory() as session, session.begin():
        await queue.enqueue(session, KIND, {"n": 1}, **more)


async def row(app):
    async with app.state.engine.connect() as conn:
        found = await conn.execute(text("SELECT * FROM jobs_queue WHERE kind = :k"), {"k": KIND})
        return found.one()


async def sql(app, statement: str) -> None:
    async with app.state.engine.begin() as conn:
        await conn.execute(text(statement))


def run(app):
    return queue.run_one(app.state.settings, app.state.session_factory)


async def test_work_longer_than_the_lock_is_not_done_twice(app, handle):
    began = 0

    async def slow(ctx, payload):
        nonlocal began
        began += 1
        await asyncio.sleep(2.2)

    handle(slow)
    await add(app)
    first = asyncio.create_task(run(app))
    await asyncio.sleep(1.6)  # longer than a lock that nobody renews
    assert await run(app) is False, "it is taken"
    assert await first is True
    done = await row(app)
    assert (began, done.attempts) == (1, 1) and done.done_at is not None


async def test_work_that_always_kills_its_worker_is_given_up_and_seen(app, handle):
    began = 0

    async def deadly(ctx, payload):
        nonlocal began
        began += 1
        raise asyncio.CancelledError  # the program ends here: nothing is written down

    handle(deadly)
    await add(app, max_attempts=2)
    for _ in range(2):
        with pytest.raises(asyncio.CancelledError):
            await run(app)
        await sql(app, "UPDATE jobs_queue SET locked_at = locked_at - interval '1 minute'")
    assert await run(app) is True
    assert await run(app) is False
    end = await row(app)
    assert (began, end.attempts, end.last_error, end.payload) == (2, 2, "WorkerStopped", {})
    assert end.failed_at is not None and end.done_at is None
    async with app.state.session_factory() as session:
        assert (await queue_repo.depth(session))[1] == 1


@pytest.mark.parametrize("ending", ["done", "failed"])
async def test_a_worker_that_lost_the_job_leaves_the_others_result(app, handle, ending):
    """The computer slept: the lock ran out, and another worker has the job."""
    go = asyncio.Event()

    async def slept(ctx, payload):
        await sql(app, "UPDATE jobs_queue SET attempts = attempts + 1, last_error = 'theirs'")
        go.set()
        if ending == "failed":
            raise RuntimeError

    handle(slept)
    await add(app)
    assert await run(app) is True
    kept = await row(app)
    assert go.is_set() and kept.attempts == 2
    assert kept.done_at is None and kept.last_error == "theirs"
    assert kept.locked_at is not None and kept.payload == {"n": 1}


async def test_work_stops_when_the_job_is_lost(app, handle):
    finished = False

    async def long(ctx, payload):
        nonlocal finished
        await sql(app, "UPDATE jobs_queue SET attempts = attempts + 1")
        await asyncio.sleep(5)
        finished = True

    handle(long)
    await add(app)
    assert await asyncio.wait_for(run(app), 3) is True
    assert not finished and (await row(app)).done_at is None


async def test_work_that_hangs_ends_and_is_tried_again(app, handle, monkeypatch):
    monkeypatch.setattr(queue, "MOST", timedelta(seconds=0.3), raising=False)
    handle(lambda ctx, payload: asyncio.sleep(30))
    await add(app)
    assert await asyncio.wait_for(run(app), 5) is True
    waiting = await row(app)
    assert waiting.last_error == "TimeoutError" and waiting.locked_at is None
    assert waiting.done_at is None and waiting.failed_at is None

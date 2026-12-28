"""Live updates over Postgres LISTEN/NOTIFY: what changed, never the data itself.

`publish` runs inside the writer's transaction. The `Hub` holds one listening connection per
process and decides, for every event and every open stream, whether that person may hear of it.
"""

import asyncio
import contextlib
import json
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import asyncpg
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.errors import AppError
from app.core.logging import get_logger
from app.repositories import live as live_repo
from app.repositories import orgs as org_repo
from app.repositories import tokens as token_repo
from app.repositories import users as user_repo
from app.services import access, auth_service

CHANNEL = "rune_live"
# A NOTIFY payload is limited to 8000 bytes.
_USERS_PER_EVENT = 100
QUEUE_SIZE = 200
STREAMS_PER_USER = 12
PROOF_SECONDS = 5.0
# What guests may hear of; the same line the activity feed draws.
GUEST_TOPICS = ("request", "review", "project", "resource", "workspace")


async def publish(
    session: AsyncSession,
    topic: str,
    *,
    org_id: uuid.UUID | None = None,
    workspace_id: uuid.UUID | None = None,
    object_type: str | None = None,
    object_id: uuid.UUID | None = None,
    users: list[uuid.UUID] | None = None,
    staff_only: bool = False,
    revision: int | None = None,
) -> None:
    """With `users` the event is theirs alone; otherwise the organisation and workspace decide."""
    base: dict[str, Any] = {
        "topic": topic,
        "org_id": org_id and str(org_id),
        "object_type": object_type,
        "object_id": object_id and str(object_id),
    }
    if revision is not None:
        base["revision"] = revision
    if users is None:
        if org_id is None:
            return
        base["workspace_id"] = workspace_id and str(workspace_id)
        base["staff_only"] = staff_only
        await live_repo.notify(session, CHANNEL, json.dumps(base))
        return
    for start in range(0, len(users), _USERS_PER_EVENT):
        chunk = [str(u) for u in users[start : start + _USERS_PER_EVENT]]
        await live_repo.notify(session, CHANNEL, json.dumps({**base, "users": chunk}))


async def session_alive(session: AsyncSession, user_id: uuid.UUID, sid: uuid.UUID | None) -> bool:
    """The same test a request passes: signing out or revoking a session ends its stream."""
    user = await user_repo.get_by_id(session, user_id)
    if user is None or user.deleted_at is not None:
        return False
    if sid is None:
        return True
    live = await token_repo.live_token(session, user_id, sid, datetime.now(UTC))
    if live is None:
        return False
    return not live.sso_org_id or await auth_service.sso_session_allowed(
        session, user_id, live.sso_org_id
    )


async def may_hear(session: AsyncSession, user_id: uuid.UUID, event: dict[str, Any]) -> bool:
    if "users" in event:
        return str(user_id) in event["users"]
    org_id = uuid.UUID(event["org_id"])
    # Asked first, so that strangers to an organisation are not logged as refused.
    membership = await org_repo.get_membership(session, org_id, user_id)
    if membership is None or membership.status != "active":
        return False
    try:
        ctx = await access.authorize_org(session, user_id, org_id)
        if ctx.is_guest and (event["staff_only"] or event["object_type"] not in GUEST_TOPICS):
            return False
        if event["workspace_id"] is None:
            return ctx.sees_org_wide
        await access.authorize_workspace(session, ctx, uuid.UUID(event["workspace_id"]))
    except AppError:
        return False
    return True


def for_client(event: dict[str, Any]) -> dict[str, Any]:
    """Who else was told stays on the server."""
    return {k: v for k, v in event.items() if k not in ("users", "workspace_id", "staff_only")}


def connect_args(engine: AsyncEngine) -> dict[str, Any]:
    """The main pool's own settings, so that an address with `ssl=require` works here as well."""
    _, options = engine.dialect.create_connect_args(engine.url)
    ours = ("async_creator_fn", "async_fallback")  # SQLAlchemy's, unknown to asyncpg
    return {
        "timeout": 10,
        **{k: v for k, v in options.items() if k not in ours and "prepared_statement" not in k},
    }


@dataclass(eq=False)
class Stream:
    user_id: uuid.UUID
    session_id: uuid.UUID | None
    # None ends the stream.
    queue: asyncio.Queue[dict[str, Any] | None] = field(
        default_factory=lambda: asyncio.Queue(QUEUE_SIZE)
    )

    def put(self, event: dict[str, Any]) -> None:
        if self.queue.full():
            self.close()  # too slow to keep up: it reconnects and asks for everything again
        else:
            self.queue.put_nowait(event)

    def close(self) -> None:
        while not self.queue.empty():
            self.queue.get_nowait()
        self.queue.put_nowait(None)


class Hub:
    """One per process. It listens only while somebody is connected."""

    def __init__(self, engine: AsyncEngine, factory: async_sessionmaker[AsyncSession]) -> None:
        self._connect_args = connect_args(engine)
        self._factory = factory
        self.streams: set[Stream] = set()
        self._lock = asyncio.Lock()
        self._connection: asyncpg.Connection | None = None
        self._inbox: asyncio.Queue[str] = asyncio.Queue()
        self._dispatcher: asyncio.Task[None] | None = None

    async def open(self, user_id: uuid.UUID, session_id: uuid.UUID | None) -> Stream:
        """Returns once events of anything committed from now on will arrive."""
        stream = Stream(user_id, session_id)
        async with self._lock:
            if self._connection is None or self._connection.is_closed():
                await self._listen()
            mine = [s for s in self.streams if s.user_id == user_id]
            if len(mine) >= STREAMS_PER_USER:
                mine[0].close()
            self.streams.add(stream)
        return stream

    async def release(self, stream: Stream) -> None:
        self.streams.discard(stream)
        async with self._lock:
            if not self.streams:
                await self._stop()

    async def close(self) -> None:
        for stream in list(self.streams):
            stream.close()
        async with self._lock:
            await self._stop()

    async def _listen(self) -> None:
        connection = await asyncpg.connect(**self._connect_args)
        try:
            await self._prove(connection)
            await connection.add_listener(CHANNEL, lambda *args: self._inbox.put_nowait(args[-1]))
        except BaseException:
            connection.terminate()
            raise
        # Events missed while it was down cannot be replayed: everyone reconnects.
        connection.add_termination_listener(lambda _: self._lost())
        self._connection = connection
        if self._dispatcher is None or self._dispatcher.done():
            self._dispatcher = asyncio.create_task(self._dispatch())

    async def _prove(self, connection: asyncpg.Connection) -> None:
        """A connection pooler accepts LISTEN and then delivers nothing. Without this the screens
        would switch their timers off and never hear of anything."""
        channel, heard = f"{CHANNEL}_{uuid.uuid4().hex}", asyncio.Event()

        def hear(*_: object) -> None:
            heard.set()

        await connection.add_listener(channel, hear)
        async with self._factory() as session:
            await live_repo.notify(session, channel, "")
            await session.commit()
        await asyncio.wait_for(heard.wait(), PROOF_SECONDS)
        await connection.remove_listener(channel, hear)

    def _lost(self) -> None:
        for stream in list(self.streams):
            stream.close()

    async def _stop(self) -> None:
        if self._dispatcher is not None:
            self._dispatcher.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._dispatcher
            self._dispatcher = None
        connection, self._connection = self._connection, None
        if connection is not None and not connection.is_closed():
            with contextlib.suppress(Exception):
                await connection.close(timeout=5)
        self._inbox = asyncio.Queue()

    async def _dispatch(self) -> None:
        while True:
            payload = await self._inbox.get()
            try:
                await self._deliver(json.loads(payload))
            except Exception as exc:
                get_logger().error("live_delivery_failed", error_type=type(exc).__name__)
                self._lost()

    async def _deliver(self, event: dict[str, Any]) -> None:
        for stream in list(self.streams):
            if "users" in event and str(stream.user_id) not in event["users"]:
                continue
            async with self._factory() as session:
                allowed = await session_alive(
                    session, stream.user_id, stream.session_id
                ) and await may_hear(session, stream.user_id, event)
                await session.rollback()
            if allowed:
                stream.put(for_client(event))

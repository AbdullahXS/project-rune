"""The live stream of a signed-in session, and who is on a project."""

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from typing import Annotated

import anyio
from fastapi import APIRouter, Depends, Path, Request, Response
from fastapi.responses import StreamingResponse

from app.api.deps import CurrentUser, SessionDep, projects_rate_limit
from app.schemas.live import TAB, HereIn, PeopleOut
from app.services import live, presence_service

router = APIRouter(tags=["live"], dependencies=[Depends(projects_rate_limit)])

BEAT_SECONDS = 8.0
# A stream is reopened now and then, so it never outlives a change to how one signs in by long.
MAX_SECONDS = 15 * 60


def _frame(event: dict) -> str:
    return f"data: {json.dumps(event, separators=(',', ':'))}\n\n"


async def _events(
    request: Request, user_id: uuid.UUID, session_id: uuid.UUID | None
) -> AsyncIterator[str]:
    hub: live.Hub = request.app.state.live
    stream = await hub.open(user_id, session_id)
    clock = asyncio.get_running_loop().time
    try:
        yield _frame({"topic": "ready"})
        beat, end = clock() + BEAT_SECONDS, clock() + MAX_SECONDS
        while clock() < end:
            try:
                event = await asyncio.wait_for(stream.queue.get(), max(0.0, beat - clock()))
            except TimeoutError:
                async with request.app.state.session_factory() as session:
                    if not await live.session_alive(session, user_id, session_id):
                        return
                beat = clock() + BEAT_SECONDS
                yield _frame({"topic": "beat"})
                continue
            if event is None:
                return
            yield _frame(event)
    finally:
        # The request is being cancelled when the other side has gone.
        with anyio.CancelScope(shield=True):
            await hub.release(stream)


# The session dependency has committed and given its connection back before the first byte.
@router.get("/live", response_class=StreamingResponse)
async def stream_events(request: Request, user: CurrentUser) -> StreamingResponse:
    return StreamingResponse(
        _events(request, user.id, getattr(request.state, "session_id", None)),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.put("/projects/{project_id}/presence")
async def presence_here(
    project_id: uuid.UUID, body: HereIn, user: CurrentUser, session: SessionDep
) -> PeopleOut:
    people = await presence_service.here(
        session, user.id, project_id, body.tab_id, body.page_id, body.selected
    )
    return PeopleOut.model_validate({"people": people})


@router.delete("/projects/{project_id}/presence/{tab_id}", status_code=204)
async def presence_leave(
    project_id: uuid.UUID,
    tab_id: Annotated[str, Path(pattern=TAB)],
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await presence_service.leave(session, user.id, project_id, tab_id)
    return Response(status_code=204)

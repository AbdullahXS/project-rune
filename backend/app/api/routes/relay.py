"""Find: sources a browser may not read by itself, through a closed list (`services/relay.py`)."""

from typing import Literal

from fastapi import APIRouter, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.core.errors import AppError
from app.services import rate_service, relay

router = APIRouter(prefix="/relay", tags=["relay"])


class RelaySources(BaseModel):
    sources: list[str]


class RelayIn(BaseModel):
    """In a body, never in the address of the request: addresses are logged, bodies are not."""

    model_config = ConfigDict(extra="forbid")

    source: Literal["nasa", "cleveland", "ambientcg", "polyhaven"]
    url: str = Field(min_length=9, max_length=2048)
    kind: relay.Kind


async def _limited(request: Request, settings, user_id) -> None:
    """Its own count: one page of results asks for many small pictures at once."""
    if not settings.rate_limit_enabled:
        return
    allowed, _, retry_after = await rate_service.check(
        settings,
        request.app.state.rate_engine,
        request.app.state.limiter,
        f"relay:{user_id}",
        settings.rate_limit_relay_per_minute,
    )
    if not allowed:
        raise AppError(
            429,
            "rate_limited",
            "Too many requests",
            {"retry_after": retry_after},
            headers={"Retry-After": str(retry_after)},
        )


@router.get("")
async def relay_sources(user: CurrentUser, settings: SettingsDep) -> RelaySources:
    """Which sources this server passes on."""
    return RelaySources(sources=relay.offered(settings.relay_sources))


@router.post(
    "",
    response_class=Response,
    responses={200: {"content": {"application/json": {}, "application/octet-stream": {}}}},
)
async def fetch_through_relay(
    data: RelayIn, request: Request, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> Response:
    await _limited(request, settings, user.id)
    if data.source not in relay.offered(settings.relay_sources):
        raise AppError(404, "source_off", "This source is switched off here")
    await session.commit()  # no connection is held while the other side answers
    headers = {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    }
    try:
        if data.kind == "json":
            body = await relay.read_json(data.source, data.url)
            return Response(body, media_type="application/json", headers=headers)
        answer = await relay.open_file(data.source, data.url, "file")
    except relay.RelayRefused as exc:
        raise AppError(exc.status, exc.code, exc.message) from None
    if answer.size is not None:
        headers["Content-Length"] = str(answer.size)
    headers["Content-Disposition"] = "attachment"
    return StreamingResponse(answer.chunks, media_type="application/octet-stream", headers=headers)

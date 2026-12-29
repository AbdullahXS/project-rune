"""GET /play/{ticket}: where a player reads a film; see `services/play_service.py`."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Path, Request, Response

from app.api.deps import SessionDep, SettingsDep, StorageDep, client_ip
from app.api.files import ranged_response
from app.core.errors import AppError
from app.services import play_service, rate_service


async def _limited(request: Request, settings: SettingsDep) -> None:
    """Its own count: a film is many requests, and jumping around in it even more."""
    if not settings.rate_limit_enabled:
        return
    allowed, _, retry_after = await rate_service.check(
        settings,
        request.app.state.rate_engine,
        request.app.state.limiter,
        f"play:{client_ip(request)}",
        settings.rate_limit_play_per_minute,
    )
    if not allowed:
        raise AppError(
            429,
            "rate_limited",
            "Too many requests",
            {"retry_after": retry_after},
            headers={"Retry-After": str(retry_after)},
        )


router = APIRouter(prefix="/play", tags=["play"], dependencies=[Depends(_limited)])


@router.get("/{ticket}", response_class=Response)
async def play(
    ticket: Annotated[str, Path(min_length=20, max_length=100)],
    session: SessionDep,
    storage: StorageDep,
    range_: Annotated[str | None, Header(alias="Range", max_length=100)] = None,
) -> Response:
    """A part of the film, at most 4 MB at a time. Players ask for the next one themselves."""
    blob, name = await play_service.play(session, ticket)
    return ranged_response(
        storage,
        blob.storage_key,
        blob.bytes,
        blob.mime,
        name,
        range_,
        most=play_service.PART_BYTES,
        inline=True,
    )

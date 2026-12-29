"""From a link: the server fetches a picture or CSV the browser is not allowed to read itself."""

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, SessionDep, SettingsDep, default_rate_limit
from app.core.errors import AppError
from app.services import link_fetch, rate_service

router = APIRouter(prefix="/links", tags=["links"], dependencies=[Depends(default_rate_limit)])

PER_MINUTE = 20


class LinkIn(BaseModel):
    """In a body, never in the address of the request: addresses are logged, bodies are not."""

    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=9, max_length=2048)
    kind: link_fetch.Kind


@router.post(
    "/file",
    response_class=Response,
    responses={200: {"content": {"application/octet-stream": {}}}},
)
async def file_from_link(
    data: LinkIn, request: Request, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> Response:
    if settings.rate_limit_enabled:
        allowed, _, retry_after = await rate_service.check(
            settings,
            request.app.state.rate_engine,
            request.app.state.limiter,
            f"link:{user.id}",
            PER_MINUTE,
        )
        if not allowed:
            raise AppError(
                429,
                "rate_limited",
                "Too many requests",
                {"retry_after": retry_after},
                headers={"Retry-After": str(retry_after)},
            )
    await session.commit()  # no connection is held while the other side answers
    try:
        body, mime = await link_fetch.fetch(data.url, data.kind)
    except link_fetch.LinkRefused as exc:
        raise AppError(422, exc.code, exc.message) from None
    return Response(body, media_type=mime, headers={"Cache-Control": "no-store"})

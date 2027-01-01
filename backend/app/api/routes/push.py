"""Notices while Rune is closed: a browser is added and removed by the person who uses it.

Whether this server has them, and the key a browser needs, is in GET /capabilities.
"""

from fastapi import APIRouter, Depends, Request, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, default_rate_limit
from app.schemas.activity import PushBrowserIn, PushEndpointIn
from app.services import push_service

router = APIRouter(
    prefix="/push", tags=["notifications"], dependencies=[Depends(default_rate_limit)]
)


@router.post("/browsers", status_code=204)
async def push_on(
    body: PushBrowserIn,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> Response:
    await push_service.switch_on(
        session,
        settings,
        user.id,
        getattr(request.state, "session_id", None),
        body.endpoint,
        body.keys.p256dh,
        body.keys.auth,
    )
    return Response(status_code=204)


@router.post("/browsers/remove", status_code=204)
async def push_off(body: PushEndpointIn, user: CurrentUser, session: SessionDep) -> Response:
    await push_service.switch_off(session, user.id, body.endpoint)
    return Response(status_code=204)

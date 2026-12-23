"""Single sign-on: browser redirects, so failures land on the sign-in page with a code."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse

from app.api.deps import (
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    CurrentUser,
    SessionDep,
    SettingsDep,
    auth_rate_limit,
    enforce_csrf,
)
from app.api.routes.auth import respond_with_tokens
from app.core.config import Settings
from app.core.errors import AppError
from app.schemas.integration import UrlOut
from app.services import access, auth_service, oidc_service

router = APIRouter(tags=["single sign-on"], dependencies=[Depends(auth_rate_limit)])

COOKIE = "rune_oidc"


def _bind(response: Response, settings: Settings, state: str) -> None:
    # Lax: the cookie must come back on the provider's top-level redirect.
    response.set_cookie(
        COOKIE,
        state,
        max_age=600,
        path="/auth/oidc",
        httponly=True,
        secure=bool(settings.cookie_secure),
        samesite="lax",
    )


@router.post("/auth/oidc/{org_id}/start")
async def start(
    org_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
) -> UrlOut:
    """The sign-in page calls this and sends the browser to `url`. The CSRF header means no
    other site can begin a sign-in in somebody's browser."""
    enforce_csrf(request, used_cookie=True)
    url, state = await oidc_service.start(session, settings, org_id)
    _bind(response, settings, state)
    return UrlOut(url=url)


@router.post("/orgs/{org_id}/sso/link")
async def link(
    org_id: uuid.UUID,
    response: Response,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> UrlOut:
    """The signed-in member links their account; send the browser to `url`."""
    await access.authorize_org(session, user.id, org_id, "viewer")
    url, state = await oidc_service.start(session, settings, org_id, user.id)
    _bind(response, settings, state)
    return UrlOut(url=url)


@router.get("/auth/oidc/callback", response_class=RedirectResponse)
async def callback(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    state: Annotated[str, Query(max_length=200)] = "",
    code: Annotated[str, Query(max_length=4000)] = "",
    cookie: Annotated[str | None, Cookie(alias=COOKIE)] = None,
):
    home = settings.public_app_url.rstrip("/")
    try:
        if not code:
            raise AppError(403, "sso_cancelled", "Sign-in was cancelled")
        signed_in = await auth_service.signed_in_user(
            session,
            settings,
            request.cookies.get(ACCESS_COOKIE),
            request.cookies.get(REFRESH_COOKIE),
        )
        issued = await oidc_service.finish(
            session,
            settings,
            code,
            state,
            cookie,
            request.headers.get("user-agent"),
            signed_in,
        )
    except AppError as exc:
        await session.rollback()
        response = RedirectResponse(f"{home}/login?sso_error={exc.code}", status_code=303)
    else:
        response = RedirectResponse(f"{home}/?sso=ok", status_code=303)
        if issued is not None:
            respond_with_tokens(response, settings, issued, desktop=False)
    response.delete_cookie(COOKIE, path="/auth/oidc")
    return response

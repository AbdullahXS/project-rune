from fastapi import APIRouter, Depends, Request, Response

from app.api.deps import (
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    CurrentUser,
    SessionDep,
    SettingsDep,
    auth_rate_limit,
    default_rate_limit,
    enforce_csrf,
    limit_refresh,
)
from app.core.config import Settings
from app.core.errors import AppError
from app.schemas.auth import AuthOut, LoginIn, ProfileUpdate, RefreshIn, RegisterIn, UserOut
from app.services import account_service, auth_service
from app.services.auth_service import IssuedTokens

router = APIRouter(prefix="/auth", tags=["auth"])


def _set_cookies(response: Response, settings: Settings, issued: IssuedTokens) -> None:
    common = {"httponly": True, "secure": bool(settings.cookie_secure), "samesite": "lax"}
    response.set_cookie(
        ACCESS_COOKIE, issued.access_token, max_age=settings.access_ttl_seconds, path="/", **common
    )
    # Refresh cookie is only ever sent to /auth/* endpoints.
    response.set_cookie(
        REFRESH_COOKIE,
        issued.refresh_token,
        max_age=settings.refresh_ttl_seconds,
        path="/auth",
        **common,
    )


def respond_with_tokens(
    response: Response, settings: Settings, issued: IssuedTokens, desktop: bool
) -> AuthOut:
    out = AuthOut(user=UserOut.model_validate(issued.user), expires_in=settings.access_ttl_seconds)
    if desktop:
        out.access_token = issued.access_token
        out.refresh_token = issued.refresh_token
    else:
        _set_cookies(response, settings, issued)
    return out


@router.post("/register", status_code=201, dependencies=[Depends(auth_rate_limit)])
async def register(
    body: RegisterIn,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
) -> AuthOut:
    issued = await auth_service.register(
        session,
        settings,
        body.email,
        body.password,
        body.display_name,
        request.headers.get("user-agent"),
        body.invitation,
    )
    # Registration always sets cookies; desktop clients should call /auth/login afterwards
    # with client="desktop" (keeps tokens in the body path in a single place).
    return respond_with_tokens(response, settings, issued, desktop=False)


@router.post("/login", dependencies=[Depends(auth_rate_limit)])
async def login(
    body: LoginIn, request: Request, response: Response, session: SessionDep, settings: SettingsDep
) -> AuthOut:
    issued = await auth_service.login(
        session, settings, body.email, body.password, request.headers.get("user-agent")
    )
    return respond_with_tokens(response, settings, issued, desktop=body.client == "desktop")


@router.post("/refresh")
async def refresh(
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    body: RefreshIn | None = None,
) -> AuthOut:
    body = body or RefreshIn()
    desktop = body.client == "desktop"
    token = body.refresh_token if desktop else request.cookies.get(REFRESH_COOKIE)
    if not desktop:
        enforce_csrf(request, used_cookie=True)
    if not token:
        raise AppError(401, "invalid_refresh_token", "Refresh token is invalid or expired")
    await limit_refresh(request, settings, await auth_service.session_of(session, token))
    issued = await auth_service.refresh(session, settings, token, request.headers.get("user-agent"))
    return respond_with_tokens(response, settings, issued, desktop)


@router.post("/logout", status_code=204, dependencies=[Depends(auth_rate_limit)])
async def logout(
    request: Request,
    response: Response,
    session: SessionDep,
    body: RefreshIn | None = None,
) -> Response:
    body = body or RefreshIn()
    desktop = body.client == "desktop"
    if not desktop:
        enforce_csrf(request, used_cookie=True)
    token = body.refresh_token if desktop else request.cookies.get(REFRESH_COOKIE)
    await auth_service.logout(session, token)
    out = Response(status_code=204)
    out.delete_cookie(ACCESS_COOKIE, path="/")
    out.delete_cookie(REFRESH_COOKIE, path="/auth")
    return out


@router.patch("/me", dependencies=[Depends(default_rate_limit)])
async def update_me(body: ProfileUpdate, user: CurrentUser, session: SessionDep) -> UserOut:
    return UserOut.model_validate(
        await account_service.update_profile(session, user, body.display_name)
    )


@router.get("/me", dependencies=[Depends(default_rate_limit)])
async def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)

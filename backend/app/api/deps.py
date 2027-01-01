"""Request dependencies: DB session, settings, rate limiting, isolated authentication."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import Settings
from app.core.errors import AppError
from app.db.session import session_scope
from app.models import User
from app.repositories import tokens as token_repo
from app.repositories import users as user_repo
from app.services import auth_service, rate_service
from app.services.security_events import network_of
from app.storage import Storage

ACCESS_COOKIE = "rune_access"
REFRESH_COOKIE = "rune_refresh"


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


SettingsDep = Annotated[Settings, Depends(get_settings_dep)]


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    async for session in session_scope(request.app.state.session_factory):
        session.info["settings"] = request.app.state.settings
        session.info["network"] = network_of(request.client.host if request.client else None)
        yield session


# scope="function": the transaction commits before the response is sent, never after it.
SessionDep = Annotated[AsyncSession, Depends(get_session, scope="function")]


def get_storage(request: Request) -> Storage:
    return request.app.state.storage


StorageDep = Annotated[Storage, Depends(get_storage)]


def client_ip(request: Request) -> str:
    # X-Forwarded-For is deliberately not trusted here; configure the proxy layer at deploy time.
    return request.client.host if request.client else "unknown"


def _extract_access(request: Request) -> tuple[str | None, bool]:
    """Returns (token, came_from_cookie). Bearer header wins over cookie."""
    header = request.headers.get("authorization", "")
    if header[:7].lower() == "bearer " and header[7:].strip():
        return header[7:].strip(), False
    cookie = request.cookies.get(ACCESS_COOKIE)
    return (cookie, True) if cookie else (None, False)


def enforce_csrf(request: Request, used_cookie: bool) -> None:
    if not security.csrf_ok(request.method, used_cookie, request.headers.get(security.CSRF_HEADER)):
        raise AppError(403, "csrf_failed", f"Missing {security.CSRF_HEADER}: 1 header")


def _rate_limit(kind: str):
    async def dep(request: Request, settings: SettingsDep) -> None:
        if not settings.rate_limit_enabled:
            return
        ip = client_ip(request)
        if kind == "share":
            # Public and token-addressed: keyed by address only.
            key, limit = f"share:{ip}", settings.rate_limit_default_per_minute
        elif kind == "auth":
            # The route's template, not the address as typed: one organisation is one bucket
            # however its id is written.
            route = getattr(request.scope.get("route"), "path", request.url.path)
            org = request.path_params.get("org_id", "")
            try:
                org = str(uuid.UUID(org))
            except ValueError:
                org = ""
            key, limit = f"auth:{route}:{org}:{ip}", settings.rate_limit_auth_per_minute
        else:
            token, _ = _extract_access(request)
            who = ""
            if token:
                try:
                    who = security.decode_access_token(token, settings.jwt_secret)["sub"]
                except security.TokenError:
                    who = ""
            key, limit = f"gen:{ip}:{who}", settings.rate_limit_default_per_minute
            if kind == "projects" and who:
                key, limit = f"projects:{ip}:{who}", settings.rate_limit_projects_per_minute
        await _count(request, settings, key, limit)

    return dep


async def _count(request: Request, settings: Settings, key: str, limit: int) -> None:
    state = request.app.state
    allowed, _, retry_after = await rate_service.check(
        settings, state.rate_engine, state.limiter, key, limit
    )
    if not allowed:
        raise AppError(
            429,
            "rate_limited",
            "Too many requests",
            {"retry_after": retry_after},
            headers={"Retry-After": str(retry_after)},
        )


async def limit_refresh(request: Request, settings: Settings, family: uuid.UUID | None) -> None:
    """By session: everybody in an office shares one address. By address where there is none."""
    if settings.rate_limit_enabled:
        who = f"session:{family}" if family else client_ip(request)
        await _count(request, settings, f"refresh:{who}", settings.rate_limit_auth_per_minute)


default_rate_limit = _rate_limit("default")
projects_rate_limit = _rate_limit("projects")
auth_rate_limit = _rate_limit("auth")
share_rate_limit = _rate_limit("share")


async def current_user(request: Request, session: SessionDep, settings: SettingsDep) -> User:
    token, used_cookie = _extract_access(request)
    if not token:
        raise AppError(401, "not_authenticated", "Authentication required")
    try:
        payload = security.decode_access_token(token, settings.jwt_secret)
    except security.TokenError as exc:
        raise AppError(401, "invalid_token", "Invalid or expired access token") from exc
    enforce_csrf(request, used_cookie)
    user = await user_repo.get_by_id(session, uuid.UUID(payload["sub"]))
    if user is None or user.deleted_at is not None:
        raise AppError(401, "invalid_token", "Invalid or expired access token")
    sid = payload.get("sid")
    if sid is not None:
        # Revoking a session (or all of them) takes effect on the next request.
        live = await token_repo.live_token(session, user.id, uuid.UUID(sid), datetime.now(UTC))
        if live is None or (
            live.sso_org_id
            and not await auth_service.sso_session_allowed(session, user.id, live.sso_org_id)
        ):
            raise AppError(401, "invalid_token", "Invalid or expired access token")
        request.state.session_id = uuid.UUID(sid)
    return user


CurrentUser = Annotated[User, Depends(current_user, scope="function")]


async def read_json_body(request: Request, session: SessionDep, settings: SettingsDep) -> bytes:
    """Read the raw body with a hard cap: reject on Content-Length first, then while streaming."""
    await session.commit()  # no connection is held while it arrives
    limit = settings.max_document_bytes + 4096  # envelope overhead
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise AppError(413, "payload_too_large", "Request body too large")
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise AppError(413, "payload_too_large", "Request body too large")
        chunks.append(chunk)
    return b"".join(chunks)


RawBody = Annotated[bytes, Depends(read_json_body)]

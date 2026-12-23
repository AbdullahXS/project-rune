"""Authentication, scopes and per-caller rate limits for /v1."""

from typing import Annotated

from fastapi import Depends, Request, Response

from app.api.deps import SessionDep, SettingsDep, client_ip
from app.core.errors import AppError
from app.services import principal as principal_service
from app.services import rate_service, scopes
from app.services.principal import Principal


async def _limit(request: Request, response: Response, settings, key: str, limit: int) -> None:
    if not settings.rate_limit_enabled:
        return
    allowed, remaining, reset = await rate_service.check(
        settings, request.app.state.rate_engine, request.app.state.limiter, key, limit
    )
    headers = {
        "X-RateLimit-Limit": str(limit),
        "X-RateLimit-Remaining": str(remaining),
        "X-RateLimit-Reset": str(reset),
    }
    response.headers.update(headers)
    request.state.rate_headers = headers
    if not allowed:
        raise AppError(
            429,
            "rate_limited",
            "Too many requests",
            {"retry_after": reset},
            headers={**headers, "Retry-After": str(reset)},
        )


async def caller(
    request: Request, response: Response, session: SessionDep, settings: SettingsDep
) -> Principal:
    header = request.headers.get("authorization", "")
    token = header[7:].strip() if header[:7].lower() == "bearer " else ""
    if not token:
        raise AppError(401, "not_authenticated", "Send Authorization: Bearer <key>")
    # By address first, before the database is asked anything about the caller.
    await _limit(
        request,
        response,
        settings,
        f"v1-ip:{client_ip(request)}",
        settings.rate_limit_v1_per_address_per_minute,
    )
    try:
        found = await principal_service.authenticate(session, settings, token)
    except AppError:
        # Guessing is limited by address.
        await _limit(
            request,
            response,
            settings,
            f"v1-bad:{client_ip(request)}",
            settings.rate_limit_auth_per_minute,
        )
        raise
    await _limit(
        request, response, settings, f"v1:{found.id}", settings.rate_limit_api_key_per_minute
    )
    session.info["workspace_limit"] = found.workspace_ids
    return found


Caller = Annotated[Principal, Depends(caller, scope="function")]


def require(scope: str):
    if scope not in scopes.SCOPES:
        raise ValueError(f"unknown scope {scope}")

    async def dep(found: Caller) -> Principal:
        if scope not in found.scopes:
            raise AppError(403, "missing_scope", f"This needs the {scope} permission")
        return found

    return Depends(dep, scope="function")

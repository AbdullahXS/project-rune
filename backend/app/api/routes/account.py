"""Email verification, password recovery, sessions, export and erasure."""

import uuid

from fastapi import APIRouter, Depends, Request, Response

from app.api.deps import (
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    CurrentUser,
    SessionDep,
    SettingsDep,
    StorageDep,
    auth_rate_limit,
    default_rate_limit,
)
from app.schemas.account import (
    Accepted,
    AccountExport,
    ChangePasswordIn,
    EmailQueued,
    ForgotIn,
    PasswordIn,
    PersonalStorage,
    ResetIn,
    SessionOut,
)
from app.schemas.org import TokenIn
from app.services import account_service, auth_service, entitlements

router = APIRouter(tags=["account"])
_sensitive = [Depends(auth_rate_limit)]
_default = [Depends(default_rate_limit)]


def _session_id(request: Request) -> uuid.UUID | None:
    return getattr(request.state, "session_id", None)


@router.post("/auth/email/verify/request", status_code=202, dependencies=_sensitive)
async def request_verification(
    user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> EmailQueued:
    return EmailQueued(queued=await auth_service.send_verification(session, settings, user))


@router.post("/auth/email/verify", status_code=204, dependencies=_sensitive)
async def verify_email(body: TokenIn, session: SessionDep) -> Response:
    await account_service.verify_email(session, body.token)
    return Response(status_code=204)


@router.post("/auth/password/forgot", status_code=202, dependencies=_sensitive)
async def forgot_password(body: ForgotIn, session: SessionDep, settings: SettingsDep) -> Accepted:
    await account_service.request_password_reset(session, settings, body.email)
    return Accepted()


@router.post("/auth/password/reset", status_code=204, dependencies=_sensitive)
async def reset_password(body: ResetIn, request: Request, session: SessionDep) -> Response:
    agent = request.headers.get("user-agent")
    await account_service.reset_password(session, body.token, body.password, agent)
    return Response(status_code=204)


@router.post("/auth/password/change", status_code=204, dependencies=_sensitive)
async def change_password(
    body: ChangePasswordIn, request: Request, user: CurrentUser, session: SessionDep
) -> Response:
    await account_service.change_password(
        session, user, body.current_password, body.new_password, _session_id(request)
    )
    return Response(status_code=204)


@router.get("/auth/storage", dependencies=_default)
async def personal_storage(user: CurrentUser, session: SessionDep) -> PersonalStorage:
    return PersonalStorage(**await entitlements.personal_storage(session, user.id))


@router.get("/auth/sessions", dependencies=_default)
async def list_sessions(
    request: Request, user: CurrentUser, session: SessionDep
) -> list[SessionOut]:
    current = _session_id(request)
    return [
        SessionOut(
            id=row.family_id,
            user_agent=row.user_agent,
            created_at=row.created_at,
            last_used_at=row.last_used_at,
            current=row.family_id == current,
        )
        for row in await account_service.list_sessions(session, user.id)
    ]


@router.delete("/auth/sessions/{session_id}", status_code=204, dependencies=_default)
async def revoke_session(session_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> Response:
    await account_service.revoke_session(session, user.id, session_id)
    return Response(status_code=204)


@router.delete("/auth/sessions", status_code=204, dependencies=_default)
async def revoke_other_sessions(
    request: Request, user: CurrentUser, session: SessionDep
) -> Response:
    await account_service.revoke_other_sessions(session, user.id, _session_id(request))
    return Response(status_code=204)


@router.get("/account/export", dependencies=_sensitive)
async def export_account(user: CurrentUser, session: SessionDep) -> AccountExport:
    return AccountExport(**await account_service.export_account(session, user))


@router.post("/account/delete", status_code=204, dependencies=_sensitive)
async def delete_account(
    body: PasswordIn, user: CurrentUser, session: SessionDep, storage: StorageDep
) -> Response:
    await account_service.delete_account(session, storage, user, body.password)
    out = Response(status_code=204)
    out.delete_cookie(ACCESS_COOKIE, path="/")
    out.delete_cookie(REFRESH_COOKIE, path="/auth")
    return out

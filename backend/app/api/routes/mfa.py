from fastapi import APIRouter, Depends, Request, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, auth_rate_limit
from app.api.routes.auth import respond_with_tokens
from app.schemas.account import (
    CodeIn,
    DisableMfaIn,
    MfaSetup,
    MfaStatus,
    MfaVerifyIn,
    PasswordIn,
    RecoveryCodes,
)
from app.schemas.auth import AuthOut
from app.services import mfa_service

router = APIRouter(prefix="/auth/mfa", tags=["mfa"], dependencies=[Depends(auth_rate_limit)])


@router.get("")
async def mfa_status(user: CurrentUser, session: SessionDep) -> MfaStatus:
    enabled, left = await mfa_service.status(session, user.id)
    return MfaStatus(enabled=enabled, recovery_codes_left=left)


@router.post("/setup")
async def setup_mfa(
    body: PasswordIn, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> MfaSetup:
    secret, uri = await mfa_service.setup(session, settings, user, body.password)
    return MfaSetup(secret=secret, otpauth_uri=uri)


@router.post("/enable")
async def enable_mfa(
    body: CodeIn, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> RecoveryCodes:
    codes = await mfa_service.enable(session, settings, user.id, body.code)
    return RecoveryCodes(recovery_codes=codes)


@router.post("/disable", status_code=204)
async def disable_mfa(
    body: DisableMfaIn, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> Response:
    await mfa_service.disable(session, settings, user, body.password, body.code)
    return Response(status_code=204)


@router.post("/recovery-codes")
async def regenerate_recovery_codes(
    body: CodeIn, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> RecoveryCodes:
    codes = await mfa_service.regenerate_codes(session, settings, user.id, body.code)
    return RecoveryCodes(recovery_codes=codes)


@router.post("/verify")
async def verify_mfa(
    body: MfaVerifyIn,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
) -> AuthOut:
    issued = await mfa_service.complete_login(
        session, settings, body.mfa_token, body.code, request.headers.get("user-agent")
    )
    return respond_with_tokens(response, settings, issued, desktop=body.client == "desktop")

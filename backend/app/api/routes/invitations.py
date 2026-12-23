import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import (
    CurrentUser,
    SessionDep,
    SettingsDep,
    auth_rate_limit,
    default_rate_limit,
)
from app.models import Invitation
from app.schemas.org import (
    InvitationAccepted,
    InvitationCreate,
    InvitationCreated,
    InvitationOut,
    InvitationPreview,
    TokenIn,
)
from app.services import invitation_service

router = APIRouter(tags=["invitations"])
_managed = [Depends(default_rate_limit)]


def _fields(row: Invitation) -> dict:
    return {
        "id": row.id,
        "email": row.email,
        "role": row.role,
        "workspace_ids": row.workspace_ids,
        "workspace_level": row.workspace_level,
        "status": invitation_service.status_of(row),
        "expires_at": row.expires_at,
        "created_at": row.created_at,
    }


@router.get("/orgs/{org_id}/invitations", dependencies=_managed)
async def list_invitations(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[InvitationOut]:
    rows = await invitation_service.list_invitations(session, user.id, org_id)
    return [InvitationOut(**_fields(r)) for r in rows]


@router.post("/orgs/{org_id}/invitations", status_code=201, dependencies=_managed)
async def create_invitation(
    org_id: uuid.UUID,
    body: InvitationCreate,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> InvitationCreated:
    made = await invitation_service.create_invitation(
        session,
        settings,
        user.id,
        org_id,
        body.email,
        body.role,
        body.workspace_ids,
        body.workspace_level,
    )
    return InvitationCreated(
        **_fields(made.invitation), email_queued=made.email_queued, token=made.token
    )


@router.delete("/orgs/{org_id}/invitations/{invitation_id}", status_code=204, dependencies=_managed)
async def revoke_invitation(
    org_id: uuid.UUID, invitation_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await invitation_service.revoke_invitation(session, user.id, org_id, invitation_id)
    return Response(status_code=204)


# POST keeps the token out of URLs and access logs.
@router.post("/invitations/preview", dependencies=[Depends(auth_rate_limit)])
async def preview_invitation(body: TokenIn, session: SessionDep) -> InvitationPreview:
    row, org_name = await invitation_service.preview(session, body.token)
    return InvitationPreview(
        organisation_name=org_name, email=row.email, role=row.role, expires_at=row.expires_at
    )


@router.post("/invitations/accept", dependencies=[Depends(auth_rate_limit)])
async def accept_invitation(
    body: TokenIn, user: CurrentUser, session: SessionDep
) -> InvitationAccepted:
    org_id, role = await invitation_service.accept(session, user, body.token)
    return InvitationAccepted(org_id=org_id, role=role)

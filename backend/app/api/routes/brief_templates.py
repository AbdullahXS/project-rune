import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.production import TemplateIn, TemplateOut
from app.services import request_service

router = APIRouter(
    prefix="/orgs/{org_id}/brief-templates",
    tags=["briefs"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def list_templates(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[TemplateOut]:
    rows = await request_service.list_templates(session, user.id, org_id)
    return [TemplateOut.model_validate(r) for r in rows]


@router.post("", status_code=201)
async def create_template(
    org_id: uuid.UUID, body: TemplateIn, user: CurrentUser, session: SessionDep
) -> TemplateOut:
    return TemplateOut.model_validate(
        await request_service.save_template(session, user.id, org_id, body.model_dump())
    )


@router.put("/{template_id}")
async def update_template(
    org_id: uuid.UUID,
    template_id: uuid.UUID,
    body: TemplateIn,
    user: CurrentUser,
    session: SessionDep,
) -> TemplateOut:
    return TemplateOut.model_validate(
        await request_service.save_template(
            session, user.id, org_id, body.model_dump(), template_id
        )
    )


@router.delete("/{template_id}", status_code=204)
async def delete_template(
    org_id: uuid.UUID, template_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await request_service.delete_template(session, user.id, org_id, template_id)
    return Response(status_code=204)

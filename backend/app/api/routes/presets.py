import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.production import PresetIn, PresetOut
from app.services import delivery_service

router = APIRouter(
    prefix="/orgs/{org_id}/export-presets",
    tags=["export presets"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def list_presets(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[PresetOut]:
    rows = await delivery_service.list_presets(session, user.id, org_id)
    return [PresetOut.model_validate(r) for r in rows]


@router.post("", status_code=201)
async def create_preset(
    org_id: uuid.UUID, body: PresetIn, user: CurrentUser, session: SessionDep
) -> PresetOut:
    return PresetOut.model_validate(
        await delivery_service.save_preset(session, user.id, org_id, body.model_dump())
    )


@router.put("/{preset_id}")
async def update_preset(
    org_id: uuid.UUID,
    preset_id: uuid.UUID,
    body: PresetIn,
    user: CurrentUser,
    session: SessionDep,
) -> PresetOut:
    return PresetOut.model_validate(
        await delivery_service.save_preset(session, user.id, org_id, body.model_dump(), preset_id)
    )


@router.delete("/{preset_id}", status_code=204)
async def delete_preset(
    org_id: uuid.UUID, preset_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await delivery_service.delete_preset(session, user.id, org_id, preset_id)
    return Response(status_code=204)

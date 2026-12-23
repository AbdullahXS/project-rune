import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.production import JobOut, ProcedureIn, ProcedureOut
from app.services import procedure_service

router = APIRouter(
    prefix="/orgs/{org_id}/procedures",
    tags=["procedures"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def list_procedures(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[ProcedureOut]:
    rows = await procedure_service.list_procedures(session, user.id, org_id)
    return [ProcedureOut.model_validate(r) for r in rows]


@router.post("", status_code=201)
async def create_procedure(
    org_id: uuid.UUID, body: ProcedureIn, user: CurrentUser, session: SessionDep
) -> ProcedureOut:
    return ProcedureOut.model_validate(
        await procedure_service.save_procedure(session, user.id, org_id, body.model_dump())
    )


@router.put("/{procedure_id}")
async def update_procedure(
    org_id: uuid.UUID,
    procedure_id: uuid.UUID,
    body: ProcedureIn,
    user: CurrentUser,
    session: SessionDep,
) -> ProcedureOut:
    return ProcedureOut.model_validate(
        await procedure_service.save_procedure(
            session, user.id, org_id, body.model_dump(), procedure_id
        )
    )


@router.delete("/{procedure_id}", status_code=204)
async def delete_procedure(
    org_id: uuid.UUID, procedure_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await procedure_service.delete_procedure(session, user.id, org_id, procedure_id)
    return Response(status_code=204)


@router.post("/{procedure_id}/run", status_code=201)
async def run_procedure(
    org_id: uuid.UUID, procedure_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> JobOut:
    return JobOut.model_validate(
        await procedure_service.run_now(session, user.id, org_id, procedure_id)
    )

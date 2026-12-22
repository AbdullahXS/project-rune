import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.project import SnapshotCreate, SnapshotOut, SnapshotSummary
from app.services import project_service

router = APIRouter(
    prefix="/projects/{project_id}/snapshots",
    tags=["snapshots"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def list_snapshots(
    project_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[SnapshotSummary]:
    rows = await project_service.list_snapshots(session, user.id, project_id, limit)
    return [SnapshotSummary.model_validate(r, from_attributes=True) for r in rows]


@router.post("", status_code=201)
async def create_snapshot(
    project_id: uuid.UUID, body: SnapshotCreate, user: CurrentUser, session: SessionDep
) -> SnapshotSummary:
    snap = await project_service.create_snapshot(
        session, user.id, project_id, body.label, body.reason
    )
    return SnapshotSummary.model_validate(snap)


@router.get("/{snapshot_id}")
async def get_snapshot(
    project_id: uuid.UUID, snapshot_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> SnapshotOut:
    return SnapshotOut.model_validate(
        await project_service.get_snapshot(session, user.id, project_id, snapshot_id)
    )

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import ValidationError

from app.api.deps import (
    CurrentUser,
    RawBody,
    SessionDep,
    SettingsDep,
    StorageDep,
    default_rate_limit,
)
from app.core.errors import AppError
from app.schemas.project import (
    OrgProjectCreate,
    ProjectMove,
    ProjectOut,
    ProjectPage,
    ProjectSummary,
)
from app.services import project_service

router = APIRouter(tags=["org_projects"], dependencies=[Depends(default_rate_limit)])


@router.get("/orgs/{org_id}/projects")
async def list_org_projects(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    workspace_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> ProjectPage:
    rows, next_cursor = await project_service.list_org_projects(
        session, user.id, org_id, workspace_id, limit, cursor
    )
    return ProjectPage(
        items=[ProjectSummary.model_validate(r, from_attributes=True) for r in rows],
        next_cursor=next_cursor,
    )


@router.post("/orgs/{org_id}/projects", status_code=201)
async def create_org_project(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    raw: RawBody,
) -> ProjectOut:
    try:
        body = OrgProjectCreate.model_validate_json(raw)
    except ValidationError as exc:
        raise AppError(422, "validation_error", "Request validation failed") from exc
    project = await project_service.create_org_project(
        session,
        user.id,
        org_id,
        body.workspace_id,
        name=body.name,
        kind=body.kind,
        folder=body.folder,
        document=body.document,
        max_bytes=settings.max_document_bytes,
    )
    return ProjectOut.model_validate(project)


@router.post("/projects/{project_id}/move")
async def move_project(
    project_id: uuid.UUID,
    body: ProjectMove,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> ProjectSummary:
    project = await project_service.move_to_workspace(
        session, storage, user.id, project_id, body.workspace_id
    )
    return ProjectSummary.model_validate(project)

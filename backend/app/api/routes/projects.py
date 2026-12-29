import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from pydantic import ValidationError

from app.api.deps import CurrentUser, RawBody, SessionDep, SettingsDep, projects_rate_limit
from app.core.errors import AppError
from app.schemas.common import ErrorEnvelope, RevisionConflictEnvelope
from app.schemas.project import (
    DocumentPut,
    ProjectCreate,
    ProjectOut,
    ProjectPage,
    ProjectSummary,
    ProjectUpdate,
    RevisionOut,
)
from app.services import project_service

router = APIRouter(
    prefix="/projects", tags=["projects"], dependencies=[Depends(projects_rate_limit)]
)


def _parse[T](model: type[T], raw: bytes) -> T:
    try:
        return model.model_validate_json(raw)  # type: ignore[attr-defined]
    except ValidationError as exc:
        details = [
            {"loc": [str(p) for p in e["loc"]], "msg": e["msg"], "type": e["type"]}
            for e in exc.errors()
        ]
        raise AppError(422, "validation_error", "Request validation failed", details) from exc


@router.get("")
async def list_projects(
    user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> ProjectPage:
    rows, next_cursor = await project_service.list_projects(session, user.id, limit, cursor)
    return ProjectPage(
        items=[ProjectSummary.model_validate(r, from_attributes=True) for r in rows],
        next_cursor=next_cursor,
    )


@router.post("", status_code=201)
async def create_project(
    user: CurrentUser, session: SessionDep, settings: SettingsDep, raw: RawBody
) -> ProjectOut:
    body = _parse(ProjectCreate, raw)
    project = await project_service.create_project(
        session,
        user.id,
        name=body.name,
        kind=body.kind,
        folder=body.folder,
        document=body.document,
        max_bytes=settings.max_document_bytes,
    )
    return ProjectOut.model_validate(project)


@router.get("/{project_id}")
async def get_project(project_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> ProjectOut:
    project, role = await project_service.get_project(session, user.id, project_id)
    return ProjectOut.model_validate(project).model_copy(update={"role": role})


@router.patch("/{project_id}")
async def update_project(
    project_id: uuid.UUID, body: ProjectUpdate, user: CurrentUser, session: SessionDep
) -> ProjectSummary:
    values = body.model_dump(exclude_unset=True)
    if values.get("name", "x") is None:
        values.pop("name")
    project = await project_service.update_project(session, user.id, project_id, values)
    return ProjectSummary.model_validate(project)


@router.put(
    "/{project_id}/document",
    responses={
        404: {"model": ErrorEnvelope, "description": "Project not found"},
        409: {
            "model": RevisionConflictEnvelope,
            "description": "base_revision is stale; error.details.current_revision is the "
            "server's revision",
        },
    },
)
async def put_document(
    project_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    raw: RawBody,
) -> RevisionOut:
    body = _parse(DocumentPut, raw)
    saved = await project_service.put_document(
        session, user.id, project_id, body.base_revision, body.document, settings.max_document_bytes
    )
    return RevisionOut.model_validate(saved._asdict())


@router.delete("/{project_id}", status_code=204)
async def delete_project(project_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> Response:
    await project_service.delete_project(session, user.id, project_id)
    return Response(status_code=204)

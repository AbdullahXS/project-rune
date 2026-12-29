"""/v1 endpoints: scope check, then the ordinary service as the person behind the key."""

import hashlib
import json
import uuid
from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, Header, Query, Request, Response
from fastapi.responses import JSONResponse

from app.api.deps import SessionDep, SettingsDep, StorageDep
from app.api.files import multipart_schema, read_upload, stream_attachment
from app.api.v1.deps import Caller, require
from app.core.errors import AppError
from app.models import Blob, Resource
from app.repositories.resources import Filters
from app.schemas import v1
from app.services import (
    delivery_service,
    job_service,
    project_service,
    public_service,
    request_service,
    resource_service,
    review_service,
    workspace_service,
)
from app.services.principal import Principal

router = APIRouter(prefix="/v1", tags=["v1"])

Limit = Annotated[int, Query(ge=1, le=100)]
IdempotencyKey = Annotated[str | None, Header(alias="Idempotency-Key")]


async def _once(
    request: Request,
    session: SessionDep,
    caller: Principal,
    key: str | None,
    fingerprint: str,
    status: int,
    produce: Callable[[], Awaitable[v1.V1Model]],
    recheck: Callable[[uuid.UUID], Awaitable[object]],
) -> JSONResponse:
    async def body():
        return (await produce()).model_dump(mode="json")

    mark = f"{request.method} {request.url.path}\n{fingerprint}".encode()

    async def again(object_id: str):
        await recheck(uuid.UUID(object_id))

    code, result = await public_service.idempotent(session, caller, key, mark, status, body, again)
    headers = getattr(request.state, "rate_headers", None)
    return JSONResponse(result, status_code=code, headers=headers)


@router.get("/me", operation_id="v1_me")
async def me(caller: Caller) -> v1.V1Caller:
    return v1.V1Caller(
        organisation_id=caller.org_id,
        kind=caller.kind,
        scopes=sorted(caller.scopes),
        workspace_ids=None if caller.workspace_ids is None else sorted(caller.workspace_ids),
    )


@router.get("/workspaces", operation_id="v1_workspaces_list")
async def list_workspaces(
    session: SessionDep, caller: Principal = require("workspaces:read")
) -> v1.V1WorkspaceList:
    rows = await workspace_service.list_workspaces(session, caller.user_id, caller.org_id)
    return v1.V1WorkspaceList(
        items=[
            v1.V1Workspace(
                id=w.id, name=w.name, client_id=w.client_id, archived=w.archived_at is not None
            )
            for w, _ in rows
        ]
    )


# Projects


@router.get("/projects", operation_id="v1_projects_list")
async def list_projects(
    session: SessionDep,
    caller: Principal = require("projects:read"),
    workspace_id: uuid.UUID | None = None,
    limit: Limit = 50,
    cursor: str | None = None,
) -> v1.V1ProjectPage:
    rows, next_cursor = await project_service.list_org_projects(
        session, caller.user_id, caller.org_id, workspace_id, limit, cursor
    )
    return v1.V1ProjectPage(
        items=[v1.V1Project.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.post(
    "/projects", status_code=201, operation_id="v1_projects_create", response_model=v1.V1Project
)
async def create_project(
    body: v1.V1ProjectCreate,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    caller: Principal = require("projects:write"),
    key: IdempotencyKey = None,
):
    async def produce():
        row = await project_service.create_org_project(
            session,
            caller.user_id,
            caller.org_id,
            body.workspace_id,
            name=body.name,
            kind=body.kind,
            folder=None,
            document=body.document,
            max_bytes=settings.max_document_bytes,
        )
        return v1.V1Project.model_validate(row)

    return await _once(
        request,
        session,
        caller,
        key,
        body.model_dump_json(),
        201,
        produce,
        lambda i: public_service.project_of(session, caller, i),
    )


@router.get("/projects/{project_id}", operation_id="v1_projects_get")
async def get_project(
    project_id: uuid.UUID, session: SessionDep, caller: Principal = require("projects:read")
) -> v1.V1Project:
    return v1.V1Project.model_validate(await public_service.project_of(session, caller, project_id))


@router.get("/projects/{project_id}/document", operation_id="v1_projects_document")
async def get_document(
    project_id: uuid.UUID, session: SessionDep, caller: Principal = require("projects:read")
) -> v1.V1Document:
    row = await public_service.project_of(session, caller, project_id)
    return v1.V1Document(revision=row.revision, document=row.document)


@router.put("/projects/{project_id}/document", operation_id="v1_projects_save_document")
async def put_document(
    project_id: uuid.UUID,
    body: v1.V1DocumentPut,
    session: SessionDep,
    settings: SettingsDep,
    caller: Principal = require("projects:write"),
) -> v1.V1Revision:
    """Safe to retry by nature: a stale base_revision answers 409."""
    await public_service.project_of(session, caller, project_id, "edit")
    saved = await project_service.put_document(
        session,
        caller.user_id,
        project_id,
        body.base_revision,
        body.document,
        settings.max_document_bytes,
    )
    return v1.V1Revision(revision=saved.revision, updated_at=saved.updated_at)


# Resources


def _resource(row: Resource, blob: Blob) -> v1.V1Resource:
    return v1.V1Resource(
        id=row.id,
        workspace_id=row.workspace_id,
        name=row.name,
        kind=row.kind,
        tags=row.tags,
        mime=blob.mime,
        bytes=blob.bytes,
        width=blob.width,
        height=blob.height,
        sha256=blob.sha256,
        created_at=row.created_at,
    )


@router.get("/resources", operation_id="v1_resources_list")
async def list_resources(
    session: SessionDep,
    caller: Principal = require("resources:read"),
    q: Annotated[str | None, Query(max_length=200)] = None,
    workspace_id: uuid.UUID | None = None,
    limit: Limit = 50,
    cursor: str | None = None,
) -> v1.V1ResourcePage:
    rows, next_cursor = await resource_service.search_resources(
        session,
        caller.user_id,
        caller.org_id,
        Filters(text=q, workspace_id=workspace_id),
        limit,
        cursor,
    )
    return v1.V1ResourcePage(items=[_resource(*r) for r in rows], next_cursor=next_cursor)


@router.post(
    "/resources",
    status_code=201,
    operation_id="v1_resources_create",
    response_model=v1.V1Resource,
    openapi_extra=multipart_schema(("name", "workspace_id")),
)
async def create_resource(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    storage: StorageDep,
    caller: Principal = require("resources:write"),
    key: IdempotencyKey = None,
):
    data, filename, fields = await read_upload(request, settings)
    try:
        workspace_id = uuid.UUID(fields["workspace_id"]) if fields.get("workspace_id") else None
    except ValueError as exc:
        raise AppError(422, "validation_error", "workspace_id is not a UUID") from exc
    name = (fields.get("name", "").strip() or filename.strip() or "Untitled")[:200]

    async def produce():
        row, blob, _ = await resource_service.create_resource(
            session,
            storage,
            caller.user_id,
            caller.org_id,
            data,
            name=name,
            workspace_id=workspace_id,
            folder_id=None,
            tags=[],
            description="",
            license="",
            source_url="",
            filename=filename,
        )
        return _resource(row, blob)

    mark = json.dumps([name, str(workspace_id), hashlib.sha256(data).hexdigest()])
    return await _once(
        request,
        session,
        caller,
        key,
        mark,
        201,
        produce,
        lambda i: resource_service.get_resource(session, caller.user_id, caller.org_id, i),
    )


@router.get("/resources/{resource_id}", operation_id="v1_resources_get")
async def get_resource(
    resource_id: uuid.UUID, session: SessionDep, caller: Principal = require("resources:read")
) -> v1.V1Resource:
    return _resource(
        *await resource_service.get_resource(session, caller.user_id, caller.org_id, resource_id)
    )


@router.get(
    "/resources/{resource_id}/content",
    response_class=Response,
    operation_id="v1_resources_content",
)
async def resource_content(
    resource_id: uuid.UUID,
    session: SessionDep,
    storage: StorageDep,
    caller: Principal = require("resources:read"),
) -> Response:
    row, blob = await resource_service.get_resource(
        session, caller.user_id, caller.org_id, resource_id
    )
    return stream_attachment(storage.stream(blob.storage_key), blob.mime, row.name, blob.bytes)


# Clients


@router.get("/clients", operation_id="v1_clients_list")
async def list_clients(
    session: SessionDep,
    caller: Principal = require("clients:read"),
    limit: Limit = 50,
    cursor: str | None = None,
) -> v1.V1ClientPage:
    rows, next_cursor = await public_service.list_clients(session, caller, limit, cursor)
    return v1.V1ClientPage(
        items=[v1.V1Client.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.get("/clients/{client_id}", operation_id="v1_clients_get")
async def get_client(
    client_id: uuid.UUID, session: SessionDep, caller: Principal = require("clients:read")
) -> v1.V1Client:
    return v1.V1Client.model_validate(await public_service.get_client(session, caller, client_id))


# Requests


@router.get("/requests", operation_id="v1_requests_list")
async def list_requests(
    session: SessionDep,
    caller: Principal = require("requests:read"),
    workspace_id: uuid.UUID | None = None,
    limit: Limit = 50,
    cursor: str | None = None,
) -> v1.V1RequestPage:
    rows, next_cursor = await request_service.list_requests(
        session, caller.user_id, caller.org_id, workspace_id, None, limit, cursor
    )
    return v1.V1RequestPage(
        items=[v1.V1Request.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.post(
    "/requests", status_code=201, operation_id="v1_requests_create", response_model=v1.V1Request
)
async def create_request(
    body: v1.V1RequestCreate,
    request: Request,
    session: SessionDep,
    caller: Principal = require("requests:write"),
    key: IdempotencyKey = None,
):
    async def produce():
        row = await request_service.create_request(
            session, caller.user_id, caller.org_id, {**body.model_dump(), "brief": None}
        )
        return v1.V1Request.model_validate(row)

    return await _once(
        request,
        session,
        caller,
        key,
        body.model_dump_json(),
        201,
        produce,
        lambda i: request_service.get_request(session, caller.user_id, caller.org_id, i),
    )


@router.get("/requests/{request_id}", operation_id="v1_requests_get")
async def get_request(
    request_id: uuid.UUID, session: SessionDep, caller: Principal = require("requests:read")
) -> v1.V1Request:
    return v1.V1Request.model_validate(
        await request_service.get_request(session, caller.user_id, caller.org_id, request_id)
    )


# Jobs


@router.get("/jobs", operation_id="v1_jobs_list")
async def list_jobs(
    session: SessionDep,
    caller: Principal = require("jobs:read"),
    workspace_id: uuid.UUID | None = None,
    status: v1.JobStatus | None = None,
    limit: Limit = 50,
    cursor: str | None = None,
) -> v1.V1JobPage:
    rows, next_cursor = await job_service.list_jobs(
        session,
        caller.user_id,
        caller.org_id,
        workspace_id=workspace_id,
        sort="created",
        limit=limit,
        cursor=cursor,
        statuses=[status] if status else [],
        assignee_id=None,
        priority=None,
        text=None,
        due_before=None,
    )
    return v1.V1JobPage(items=[v1.V1Job.model_validate(r) for r in rows], next_cursor=next_cursor)


@router.post("/jobs", status_code=201, operation_id="v1_jobs_create", response_model=v1.V1Job)
async def create_job(
    body: v1.V1JobCreate,
    request: Request,
    session: SessionDep,
    caller: Principal = require("jobs:write"),
    key: IdempotencyKey = None,
):
    async def produce():
        data = {**body.model_dump(), "assignee_ids": [], "stakeholder_ids": []}
        row = await job_service.create_job(session, caller.user_id, caller.org_id, data)
        return v1.V1Job.model_validate(row)

    return await _once(
        request,
        session,
        caller,
        key,
        body.model_dump_json(),
        201,
        produce,
        lambda i: job_service.get_job(session, caller.user_id, caller.org_id, i),
    )


@router.get("/jobs/{job_id}", operation_id="v1_jobs_get")
async def get_job(
    job_id: uuid.UUID, session: SessionDep, caller: Principal = require("jobs:read")
) -> v1.V1Job:
    return v1.V1Job.model_validate(
        await job_service.get_job(session, caller.user_id, caller.org_id, job_id)
    )


@router.patch("/jobs/{job_id}", operation_id="v1_jobs_update")
async def update_job(
    job_id: uuid.UUID,
    body: v1.V1JobUpdate,
    session: SessionDep,
    caller: Principal = require("jobs:write"),
) -> v1.V1Job:
    values = body.model_dump(exclude_unset=True)
    for name in ("title", "description", "priority"):
        if name in values and values[name] is None:
            raise AppError(422, "validation_error", f"{name} must not be null")
    return v1.V1Job.model_validate(
        await job_service.update_job(session, caller.user_id, caller.org_id, job_id, values)
    )


@router.post(
    "/jobs/{job_id}/transition", operation_id="v1_jobs_transition", response_model=v1.V1Job
)
async def transition_job(
    job_id: uuid.UUID,
    body: v1.V1Transition,
    request: Request,
    session: SessionDep,
    caller: Principal = require("jobs:write"),
    key: IdempotencyKey = None,
):
    async def produce():
        row = await job_service.transition(
            session, caller.user_id, caller.org_id, job_id, body.to, body.version
        )
        return v1.V1Job.model_validate(row)

    return await _once(
        request,
        session,
        caller,
        key,
        body.model_dump_json(),
        200,
        produce,
        lambda i: job_service.get_job(session, caller.user_id, caller.org_id, i),
    )


# Reviews and deliveries (read only)


@router.get("/reviews", operation_id="v1_reviews_list")
async def list_reviews(
    session: SessionDep,
    caller: Principal = require("reviews:read"),
    project_id: uuid.UUID | None = None,
    job_id: uuid.UUID | None = None,
    limit: Limit = 50,
    cursor: str | None = None,
) -> v1.V1ReviewPage:
    rows, next_cursor = await review_service.list_reviews(
        session, caller.user_id, caller.org_id, project_id, job_id, None, limit, cursor
    )
    return v1.V1ReviewPage(
        items=[v1.V1Review.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.get("/reviews/{review_id}", operation_id="v1_reviews_get")
async def get_review(
    review_id: uuid.UUID, session: SessionDep, caller: Principal = require("reviews:read")
) -> v1.V1Review:
    return v1.V1Review.model_validate(
        await review_service.get_review(session, caller.user_id, caller.org_id, review_id)
    )


@router.get("/deliveries", operation_id="v1_deliveries_list")
async def list_deliveries(
    session: SessionDep,
    caller: Principal = require("deliveries:read"),
    limit: Limit = 50,
    cursor: str | None = None,
) -> v1.V1DeliveryPage:
    rows, next_cursor = await delivery_service.list_deliveries(
        session, caller.user_id, caller.org_id, None, limit, cursor
    )
    return v1.V1DeliveryPage(
        items=[v1.V1Delivery.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.get("/deliveries/{delivery_id}", operation_id="v1_deliveries_get")
async def get_delivery(
    delivery_id: uuid.UUID, session: SessionDep, caller: Principal = require("deliveries:read")
) -> v1.V1DeliveryDetail:
    found = await delivery_service.get_delivery(session, caller.user_id, caller.org_id, delivery_id)
    return v1.V1DeliveryDetail.model_validate({**found, "files": found["items"]})

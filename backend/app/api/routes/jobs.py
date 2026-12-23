import uuid
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, default_rate_limit
from app.schemas.production import (
    BriefContent,
    BriefOut,
    JobCommentIn,
    JobCommentOut,
    JobCreate,
    JobOut,
    JobPage,
    JobProjectIn,
    JobUpdate,
    MemberLoad,
    Priority,
    TaskCreate,
    TaskOut,
    TaskUpdate,
    TransitionIn,
)
from app.services import job_service, request_service, task_service
from app.services.job_states import Status

router = APIRouter(prefix="/orgs/{org_id}", dependencies=[Depends(default_rate_limit)])


@router.post("/jobs", status_code=201, tags=["jobs"])
async def create_job(
    org_id: uuid.UUID, body: JobCreate, user: CurrentUser, session: SessionDep
) -> JobOut:
    return JobOut.model_validate(
        await job_service.create_job(session, user.id, org_id, body.model_dump())
    )


@router.get("/jobs", tags=["jobs"])
async def list_jobs(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    workspace_id: uuid.UUID | None = None,
    status: Annotated[list[Status] | None, Query()] = None,
    assignee_id: uuid.UUID | None = None,
    priority: Priority | None = None,
    q: Annotated[str | None, Query(max_length=200)] = None,
    due_before: date | None = None,
    sort: Literal["created", "board", "due"] = "created",
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> JobPage:
    rows, next_cursor = await job_service.list_jobs(
        session,
        user.id,
        org_id,
        workspace_id=workspace_id,
        sort=sort,
        limit=limit,
        cursor=cursor,
        statuses=status or [],
        assignee_id=assignee_id,
        priority=priority,
        text=q,
        due_before=due_before,
    )
    return JobPage(items=[JobOut.model_validate(r) for r in rows], next_cursor=next_cursor)


@router.get("/workload", tags=["jobs"])
async def workload(org_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> list[MemberLoad]:
    rows = await task_service.workload(session, user.id, org_id)
    return [MemberLoad.model_validate(r) for r in rows]


@router.get("/jobs/{job_id}", tags=["jobs"])
async def get_job(
    org_id: uuid.UUID, job_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> JobOut:
    return JobOut.model_validate(await job_service.get_job(session, user.id, org_id, job_id))


@router.patch("/jobs/{job_id}", tags=["jobs"])
async def update_job(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    body: JobUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> JobOut:
    return JobOut.model_validate(
        await job_service.update_job(session, user.id, org_id, job_id, body.changes())
    )


@router.post("/jobs/{job_id}/transition", tags=["jobs"])
async def transition_job(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    body: TransitionIn,
    user: CurrentUser,
    session: SessionDep,
) -> JobOut:
    return JobOut.model_validate(
        await job_service.transition(session, user.id, org_id, job_id, body.to, body.version)
    )


@router.post("/jobs/{job_id}/project", status_code=201, tags=["jobs"])
async def create_job_project(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    body: JobProjectIn,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> JobOut:
    """A new project for the job; its kind follows the brief's deliverables if not given."""
    return JobOut.model_validate(
        await job_service.create_project_for_job(
            session,
            user.id,
            org_id,
            job_id,
            body.name,
            body.kind,
            settings.max_document_bytes,
        )
    )


@router.get("/jobs/{job_id}/brief", tags=["briefs"])
async def get_job_brief(
    org_id: uuid.UUID, job_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> BriefOut:
    return BriefOut.model_validate(
        await request_service.job_brief(session, user.id, org_id, job_id)
    )


@router.put("/jobs/{job_id}/brief", tags=["briefs"])
async def put_job_brief(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    body: BriefContent,
    user: CurrentUser,
    session: SessionDep,
) -> BriefOut:
    return BriefOut.model_validate(
        await request_service.job_brief(session, user.id, org_id, job_id, body.model_dump())
    )


@router.get("/jobs/{job_id}/tasks", tags=["tasks"])
async def list_tasks(
    org_id: uuid.UUID, job_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[TaskOut]:
    rows = await task_service.list_tasks(session, user.id, org_id, job_id)
    return [TaskOut.model_validate(r) for r in rows]


@router.post("/jobs/{job_id}/tasks", status_code=201, tags=["tasks"])
async def create_task(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    body: TaskCreate,
    user: CurrentUser,
    session: SessionDep,
) -> TaskOut:
    return TaskOut.model_validate(
        await task_service.create_task(session, user.id, org_id, job_id, body.model_dump())
    )


@router.patch("/jobs/{job_id}/tasks/{task_id}", tags=["tasks"])
async def update_task(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    task_id: uuid.UUID,
    body: TaskUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> TaskOut:
    return TaskOut.model_validate(
        await task_service.update_task(session, user.id, org_id, job_id, task_id, body.changes())
    )


@router.delete("/jobs/{job_id}/tasks/{task_id}", status_code=204, tags=["tasks"])
async def delete_task(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    task_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await task_service.delete_task(session, user.id, org_id, job_id, task_id)
    return Response(status_code=204)


@router.get("/jobs/{job_id}/comments", tags=["job comments"])
async def list_job_comments(
    org_id: uuid.UUID, job_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[JobCommentOut]:
    rows = await task_service.list_comments(session, user.id, org_id, job_id)
    return [JobCommentOut.model_validate(r) for r in rows]


@router.post("/jobs/{job_id}/comments", status_code=201, tags=["job comments"])
async def add_job_comment(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    body: JobCommentIn,
    user: CurrentUser,
    session: SessionDep,
) -> JobCommentOut:
    return JobCommentOut.model_validate(
        await task_service.add_comment(session, user.id, org_id, job_id, body.body, body.mentions)
    )


@router.patch("/jobs/{job_id}/comments/{comment_id}", tags=["job comments"])
async def edit_job_comment(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: JobCommentIn,
    user: CurrentUser,
    session: SessionDep,
) -> JobCommentOut:
    return JobCommentOut.model_validate(
        await task_service.edit_comment(
            session, user.id, org_id, job_id, comment_id, body.body, body.mentions
        )
    )


@router.delete("/jobs/{job_id}/comments/{comment_id}", status_code=204, tags=["job comments"])
async def delete_job_comment(
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    comment_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await task_service.delete_comment(session, user.id, org_id, job_id, comment_id)
    return Response(status_code=204)

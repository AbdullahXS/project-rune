import uuid

from fastapi import APIRouter, Depends, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.project_comment import (
    ProjectCommentEdit,
    ProjectCommentIn,
    ProjectCommentOut,
    ProjectTalk,
)
from app.services import project_comment_service as service

router = APIRouter(tags=["project comments"], dependencies=[Depends(default_rate_limit)])


@router.get("/projects/{project_id}/comments")
async def list_project_comments(
    project_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ProjectTalk:
    return ProjectTalk.model_validate(await service.talk(session, user.id, project_id))


@router.get("/orgs/{org_id}/project-comments/{comment_id}")
async def get_project_comment(
    org_id: uuid.UUID, comment_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ProjectCommentOut:
    return ProjectCommentOut.model_validate(await service.one(session, user.id, org_id, comment_id))


@router.post("/projects/{project_id}/comments", status_code=201)
async def add_project_comment(
    project_id: uuid.UUID, body: ProjectCommentIn, user: CurrentUser, session: SessionDep
) -> ProjectCommentOut:
    return ProjectCommentOut.model_validate(
        await service.add(
            session,
            user.id,
            project_id,
            body=body.body,
            mentions=body.mentions,
            parent_id=body.parent_id,
            page_id=body.page_id,
            node_id=body.node_id,
        )
    )


@router.patch("/projects/{project_id}/comments/{comment_id}")
async def edit_project_comment(
    project_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: ProjectCommentEdit,
    user: CurrentUser,
    session: SessionDep,
) -> ProjectCommentOut:
    return ProjectCommentOut.model_validate(
        await service.edit(session, user.id, project_id, comment_id, body.body, body.mentions)
    )


@router.post("/projects/{project_id}/comments/{comment_id}/resolve")
async def resolve_project_comment(
    project_id: uuid.UUID, comment_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ProjectCommentOut:
    return ProjectCommentOut.model_validate(
        await service.resolve(session, user.id, project_id, comment_id, True)
    )


@router.post("/projects/{project_id}/comments/{comment_id}/reopen")
async def reopen_project_comment(
    project_id: uuid.UUID, comment_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ProjectCommentOut:
    return ProjectCommentOut.model_validate(
        await service.resolve(session, user.id, project_id, comment_id, False)
    )


@router.delete("/projects/{project_id}/comments/{comment_id}", status_code=204)
async def delete_project_comment(
    project_id: uuid.UUID, comment_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    await service.remove(session, user.id, project_id, comment_id)
    return Response(status_code=204)

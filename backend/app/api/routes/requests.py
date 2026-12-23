import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, StorageDep, default_rate_limit
from app.api.files import file_response, multipart_schema, read_upload
from app.schemas.production import (
    AttachmentOut,
    BriefContent,
    BriefOut,
    DeclineIn,
    JobOut,
    RequestCreate,
    RequestOut,
    RequestPage,
    RequestStatus,
    RequestUpdate,
)
from app.services import request_service

router = APIRouter(
    prefix="/orgs/{org_id}/requests",
    tags=["requests"],
    dependencies=[Depends(default_rate_limit)],
)


@router.post("", status_code=201)
async def create_request(
    org_id: uuid.UUID, body: RequestCreate, user: CurrentUser, session: SessionDep
) -> RequestOut:
    data = body.model_dump()
    data["brief"] = body.brief.model_dump() if body.brief else None
    row = await request_service.create_request(session, user.id, org_id, data)
    return RequestOut.model_validate(row)


@router.get("")
async def list_requests(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    workspace_id: uuid.UUID | None = None,
    status: RequestStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> RequestPage:
    rows, next_cursor = await request_service.list_requests(
        session, user.id, org_id, workspace_id, status, limit, cursor
    )
    return RequestPage(items=[RequestOut.model_validate(r) for r in rows], next_cursor=next_cursor)


@router.get("/{request_id}")
async def get_request(
    org_id: uuid.UUID, request_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> RequestOut:
    return RequestOut.model_validate(
        await request_service.get_request(session, user.id, org_id, request_id)
    )


@router.patch("/{request_id}")
async def update_request(
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    body: RequestUpdate,
    user: CurrentUser,
    session: SessionDep,
) -> RequestOut:
    return RequestOut.model_validate(
        await request_service.update_request(session, user.id, org_id, request_id, body.changes())
    )


@router.post("/{request_id}/withdraw")
async def withdraw_request(
    org_id: uuid.UUID, request_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> RequestOut:
    return RequestOut.model_validate(
        await request_service.withdraw(session, user.id, org_id, request_id)
    )


@router.post("/{request_id}/decline")
async def decline_request(
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    body: DeclineIn,
    user: CurrentUser,
    session: SessionDep,
) -> RequestOut:
    return RequestOut.model_validate(
        await request_service.decline(session, user.id, org_id, request_id, body.reason)
    )


@router.post("/{request_id}/accept")
async def accept_request(
    org_id: uuid.UUID, request_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> JobOut:
    """Creates the job. Repeating the call returns the same job."""
    return JobOut.model_validate(await request_service.accept(session, user.id, org_id, request_id))


@router.get("/{request_id}/brief")
async def get_request_brief(
    org_id: uuid.UUID, request_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> BriefOut:
    return BriefOut.model_validate(
        await request_service.request_brief(session, user.id, org_id, request_id)
    )


@router.put("/{request_id}/brief")
async def put_request_brief(
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    body: BriefContent,
    user: CurrentUser,
    session: SessionDep,
) -> BriefOut:
    return BriefOut.model_validate(
        await request_service.request_brief(session, user.id, org_id, request_id, body.model_dump())
    )


@router.post("/{request_id}/attachments", status_code=201, openapi_extra=multipart_schema())
async def add_attachment(
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
) -> AttachmentOut:
    data, filename, _ = await read_upload(request, settings)
    return AttachmentOut.model_validate(
        await request_service.add_attachment(
            session, storage, user.id, org_id, request_id, data, filename
        )
    )


@router.get("/{request_id}/attachments")
async def list_attachments(
    org_id: uuid.UUID, request_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[AttachmentOut]:
    rows = await request_service.list_attachments(session, user.id, org_id, request_id)
    return [AttachmentOut.model_validate(r) for r in rows]


@router.get("/{request_id}/attachments/{attachment_id}", response_class=Response)
async def download_attachment(
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    attachment_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
) -> Response:
    data, mime, filename = await request_service.download_attachment(
        session, storage, user.id, org_id, request_id, attachment_id
    )
    return file_response(data, mime, filename, attachment=True)

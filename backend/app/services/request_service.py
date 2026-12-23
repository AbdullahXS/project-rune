"""Requests (the way work comes in, including from guests), briefs and brief templates."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Brief, BriefTemplate, Request, RequestAttachment
from app.repositories import base as repo
from app.repositories import production as production_repo
from app.services import access, asset_service, job_service
from app.services.access import OrgContext
from app.services.activity_service import notify, record_activity
from app.services.pagination import decode_cursor, page
from app.storage import Storage


async def _request(
    session: AsyncSession,
    ctx: OrgContext,
    request_id: uuid.UUID,
    level: str = "view",
    *,
    for_update: bool = False,
) -> Request:
    return await access.authorize_row(
        session, ctx, Request, request_id, level, what="Request not found", for_update=for_update
    )


def _is_author(ctx: OrgContext, request: Request) -> bool:
    return request.created_by == ctx.user_id


async def _editable(session: AsyncSession, ctx: OrgContext, request_id: uuid.UUID) -> Request:
    """The author while it is still submitted, or production staff with edit access."""
    request = await _request(session, ctx, request_id, "comment", for_update=True)
    if _is_author(ctx, request) and request.status == "submitted":
        return request
    access.require_role(ctx, "creator")
    await access.authorize_workspace(session, ctx, request.workspace_id, "edit")
    return request


async def _log(session: AsyncSession, request: Request, actor_id: uuid.UUID, verb: str) -> None:
    await record_activity(
        session,
        org_id=request.org_id,
        actor_id=actor_id,
        verb=verb,
        object_type="request",
        object_id=request.id,
        workspace_id=request.workspace_id,
        meta={"title": request.title},
    )


async def _tell_author(
    session: AsyncSession, request: Request, actor_id: uuid.UUID, title: str
) -> None:
    if request.created_by != actor_id:
        await notify(
            session,
            user_ids=[request.created_by],
            org_id=request.org_id,
            kind="request.updated",
            title=title[:200],
            object_type="request",
            object_id=request.id,
        )


async def create_request(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, data: dict[str, Any]
) -> Request:
    ctx = await access.authorize_org(session, user_id, org_id)
    await access.authorize_workspace(session, ctx, data["workspace_id"], "comment")
    brief = data.pop("brief")
    request = await repo.add(session, Request(org_id=org_id, created_by=user_id, **data))
    if brief is not None:
        await repo.add(session, Brief(org_id=org_id, request_id=request.id, content=brief))
    await _log(session, request, user_id, "request.submitted")
    return request


async def list_requests(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    workspace_id: uuid.UUID | None,
    status: str | None,
    limit: int,
    cursor: str | None,
) -> tuple[list[Request], str | None]:
    after = decode_cursor(cursor)
    ctx = await access.authorize_org(session, user_id, org_id)
    if workspace_id is not None:
        await access.authorize_workspace(session, ctx, workspace_id)
        ids = [workspace_id]
    else:
        ids = list(await access.workspace_levels(session, ctx))
    rows = await production_repo.list_requests(session, org_id, ids, status, limit + 1, after)
    return page(rows, limit)


async def get_request(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, request_id: uuid.UUID
) -> Request:
    ctx = await access.authorize_org(session, user_id, org_id)
    return await _request(session, ctx, request_id)


async def update_request(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    values: dict[str, Any],
) -> Request:
    ctx = await access.authorize_org(session, user_id, org_id)
    request = await _editable(session, ctx, request_id)
    if request.status != "submitted":
        raise AppError(409, "request_closed", "This request can no longer be changed")
    return await repo.update(session, request, {**values, "updated_at": datetime.now(UTC)})


def _open(request: Request) -> None:
    if request.status != "submitted":
        raise AppError(
            409, "request_closed", f"This request is already {request.status}",
            {"status": request.status},
        )  # fmt: skip


async def _close(session: AsyncSession, request: Request, **values: Any) -> Request:
    return await repo.update(session, request, {**values, "updated_at": datetime.now(UTC)})


async def withdraw(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, request_id: uuid.UUID
) -> Request:
    ctx = await access.authorize_org(session, user_id, org_id)
    request = await _request(session, ctx, request_id, "comment", for_update=True)
    if not _is_author(ctx, request):
        raise access.forbidden("Only the author can withdraw a request")
    _open(request)
    await _close(session, request, status="withdrawn")
    await _log(session, request, user_id, "request.withdrawn")
    return request


async def _triage(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, request_id: uuid.UUID
) -> tuple[OrgContext, Request]:
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    access.require_role(ctx, "creator")
    return ctx, await _request(session, ctx, request_id, "edit", for_update=True)


async def decline(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    reason: str,
) -> Request:
    _, request = await _triage(session, user_id, org_id, request_id)
    _open(request)
    await _close(session, request, status="declined", decline_reason=reason)
    await _log(session, request, user_id, "request.declined")
    await _tell_author(session, request, user_id, f"Request declined: {request.title}")
    return request


async def accept(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, request_id: uuid.UUID
) -> dict[str, Any]:
    """One transaction: the job exists exactly when the request is accepted. Repeating it (or
    racing it) returns the same job, because the request row is locked first."""
    ctx, request = await _triage(session, user_id, org_id, request_id)
    if request.status == "accepted" and request.job_id is not None:
        job = await job_service.job_for(session, ctx, request.job_id)
    else:
        _open(request)
        job = await job_service.add_job(
            session,
            ctx,
            request.workspace_id,
            {
                "title": request.title,
                "description": request.description,
                "priority": request.priority,
                "due_date": request.wanted_by,
            },
        )
        brief = await production_repo.brief_for(session, org_id, request_id=request.id)
        if brief is not None:
            brief.job_id = job.id
        await _close(session, request, status="accepted", job_id=job.id)
        await _log(session, request, user_id, "request.accepted")
        await _tell_author(session, request, user_id, f"Request accepted: {request.title}")
    return (await job_service.view(session, org_id, [job]))[0]


# Attachments


async def add_attachment(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    data: bytes,
    filename: str,
) -> dict[str, Any]:
    ctx = await access.authorize_org(session, user_id, org_id)
    request = await _editable(session, ctx, request_id)
    file = await asset_service.process_upload(data)
    blob = await asset_service.store_blob(session, storage, file, org_id=org_id, user_id=None)
    row = await repo.add(
        session,
        RequestAttachment(
            org_id=org_id,
            request_id=request.id,
            blob_id=blob.id,
            filename=(filename.strip() or "attachment")[:200],
            uploaded_by=user_id,
        ),
    )
    return _attachment(row, blob)


def _attachment(row: RequestAttachment, blob: Any) -> dict[str, Any]:
    return {
        "id": row.id,
        "filename": row.filename,
        "mime": blob.mime,
        "bytes": blob.bytes,
        "created_at": row.created_at,
    }


async def list_attachments(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, request_id: uuid.UUID
) -> list[dict[str, Any]]:
    ctx = await access.authorize_org(session, user_id, org_id)
    await _request(session, ctx, request_id)
    rows = await production_repo.attachments(session, org_id, request_id)
    return [_attachment(a, b) for a, b in rows]


async def download_attachment(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    attachment_id: uuid.UUID,
) -> tuple[bytes, str, str]:
    ctx = await access.authorize_org(session, user_id, org_id)
    await _request(session, ctx, request_id)
    for row, blob in await production_repo.attachments(session, org_id, request_id):
        if row.id == attachment_id:
            return await storage.get(blob.storage_key), blob.mime, row.filename
    raise access.not_found("Attachment not found")


# Briefs


def _brief_out(brief: Brief | None, request_id=None, job_id=None) -> dict[str, Any]:
    if brief is None:
        return {"content": {}, "request_id": request_id, "job_id": job_id, "updated_at": None}
    return {
        "content": brief.content,
        "request_id": brief.request_id,
        "job_id": brief.job_id,
        "updated_at": brief.updated_at,
    }


async def _save_brief(
    session: AsyncSession, brief: Brief | None, content: dict[str, Any], **owner: Any
) -> Brief:
    if brief is None:
        return await repo.add(session, Brief(content=content, **owner))
    return await repo.update(session, brief, {"content": content, "updated_at": datetime.now(UTC)})


async def request_brief(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    request_id: uuid.UUID,
    content: dict[str, Any] | None = None,
) -> dict[str, Any]:
    ctx = await access.authorize_org(session, user_id, org_id)
    if content is None:
        await _request(session, ctx, request_id)
        brief = await production_repo.brief_for(session, org_id, request_id=request_id)
        return _brief_out(brief, request_id=request_id)
    request = await _editable(session, ctx, request_id)
    brief = await production_repo.brief_for(session, org_id, request_id=request_id)
    brief = await _save_brief(
        session, brief, content, org_id=org_id, request_id=request_id, job_id=request.job_id
    )
    return _brief_out(brief)


async def job_brief(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    content: dict[str, Any] | None = None,
) -> dict[str, Any]:
    ctx = await access.authorize_org(session, user_id, org_id)
    level = "view" if content is None else "edit"
    await job_service.job_for(session, ctx, job_id, level, for_update=content is not None)
    brief = await production_repo.brief_for(session, org_id, job_id=job_id)
    if content is None:
        return _brief_out(brief, job_id=job_id)
    return _brief_out(await _save_brief(session, brief, content, org_id=org_id, job_id=job_id))


# Templates


async def _template(
    session: AsyncSession, org_id: uuid.UUID, template_id: uuid.UUID
) -> BriefTemplate:
    row = await repo.get_in_org(session, BriefTemplate, org_id, template_id)
    if row is None:
        raise access.not_found("Template not found")
    return row


async def list_templates(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[BriefTemplate]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    return await repo.list_in_org(session, BriefTemplate, org_id, order_by=BriefTemplate.name)


async def save_template(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    values: dict[str, Any],
    template_id: uuid.UUID | None = None,
) -> BriefTemplate:
    await access.authorize_org(session, user_id, org_id, "creator")
    if template_id is None:
        return await repo.add(session, BriefTemplate(org_id=org_id, **values))
    return await repo.update(session, await _template(session, org_id, template_id), values)


async def delete_template(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, template_id: uuid.UUID
) -> None:
    await access.authorize_org(session, user_id, org_id, "creator")
    await repo.delete(session, await _template(session, org_id, template_id))

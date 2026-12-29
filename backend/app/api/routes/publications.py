"""A project's published website (ADR-0029). Visitors are served by app/publishing.py."""

import uuid

from fastapi import APIRouter, Depends, Query, Request, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, StorageDep, default_rate_limit
from app.api.files import multipart_schema, read_upload
from app.schemas.publication import (
    FormMessages,
    PublicationChange,
    PublicationStatus,
    SiteCheck,
    Visits,
)
from app.services import publication_service, site_check, visitor_service

router = APIRouter(
    prefix="/projects/{project_id}/publication",
    tags=["publishing"],
    dependencies=[Depends(default_rate_limit)],
)


@router.get("")
async def status(
    project_id: uuid.UUID, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> PublicationStatus:
    return PublicationStatus.model_validate(
        await publication_service.status(session, settings, user.id, project_id)
    )


@router.post(
    "",
    status_code=201,
    openapi_extra=multipart_schema(("home", "name", "password", "indexable", "exporter")),
)
async def publish(
    project_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    storage: StorageDep,
) -> PublicationStatus:
    """`file` is the ZIP of a website export and `home` the name of its first page. `exporter` says
    which exporter made it; without it the site counts as made by an old one."""
    publication_service.require_configured(settings)
    archive, _, fields = await read_upload(request, settings)
    return PublicationStatus.model_validate(
        await publication_service.publish(
            session,
            settings,
            storage,
            user.id,
            project_id,
            archive,
            home=fields.get("home", "index.html"),
            name=fields.get("name") or None,
            password=fields.get("password"),
            indexable=None if "indexable" not in fields else fields["indexable"] == "true",
            exporter=1 if fields.get("exporter") == "1" else 0,
        )
    )


@router.patch("")
async def change(
    project_id: uuid.UUID,
    body: PublicationChange,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> PublicationStatus:
    return PublicationStatus.model_validate(
        await publication_service.change(
            session, settings, user.id, project_id, **body.model_dump()
        )
    )


@router.delete("")
async def unpublish(
    project_id: uuid.UUID, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> PublicationStatus:
    return PublicationStatus.model_validate(
        await publication_service.unpublish(session, settings, user.id, project_id)
    )


@router.post("/versions/{number}/restore")
async def restore(
    project_id: uuid.UUID,
    number: int,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> PublicationStatus:
    return PublicationStatus.model_validate(
        await publication_service.restore(session, settings, user.id, project_id, number)
    )


@router.delete("/versions/{number}")
async def delete_version(
    project_id: uuid.UUID,
    number: int,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> PublicationStatus:
    return PublicationStatus.model_validate(
        await publication_service.delete_version(session, settings, user.id, project_id, number)
    )


@router.get("/messages")
async def messages(
    project_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    offset: int = Query(default=0, ge=0, le=100_000),
) -> FormMessages:
    return FormMessages.model_validate(
        await visitor_service.messages(session, user.id, project_id, offset)
    )


@router.get("/messages.csv", response_class=Response)
async def export_messages(
    project_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    text = await visitor_service.export_csv(session, user.id, project_id)
    return Response(
        # The mark makes spreadsheet programs read it as UTF-8.
        "\ufeff" + text,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="messages.csv"',
            "Cache-Control": "no-store",
        },
    )


@router.delete("/messages", status_code=204)
async def delete_messages(project_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> None:
    await visitor_service.delete(session, user.id, project_id)


@router.delete("/messages/{message_id}", status_code=204)
async def delete_message(
    project_id: uuid.UUID, message_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> None:
    await visitor_service.delete(session, user.id, project_id, message_id)


@router.get("/visits")
async def visits(
    project_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    days: int = Query(default=30, ge=1, le=400),
) -> Visits:
    return Visits.model_validate(await visitor_service.visits(session, user.id, project_id, days))


@router.post("/check")
async def check(
    project_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    storage: StorageDep,
) -> SiteCheck:
    """On request only: asks the publishing server and the pages the site links to."""
    return SiteCheck.model_validate(
        await site_check.check(
            session,
            settings,
            storage,
            request.app.state.rate_engine,
            request.app.state.limiter,
            user.id,
            project_id,
        )
    )

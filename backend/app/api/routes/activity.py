import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import CurrentUser, SessionDep, default_rate_limit
from app.schemas.activity import ActivityOut, ActivityPage, NotificationOut, NotificationPage
from app.schemas.production import Preference, PreferencePatch
from app.services import activity_service

router = APIRouter(dependencies=[Depends(default_rate_limit)])


@router.get("/orgs/{org_id}/activity", tags=["activity"])
async def list_activity(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> ActivityPage:
    rows, next_cursor = await activity_service.list_activity(
        session, user.id, org_id, limit, cursor
    )
    return ActivityPage(
        items=[ActivityOut.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.get("/notifications", tags=["notifications"])
async def list_notifications(
    user: CurrentUser,
    session: SessionDep,
    unread: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> NotificationPage:
    rows, next_cursor = await activity_service.list_notifications(
        session, user.id, unread, limit, cursor
    )
    return NotificationPage(
        items=[NotificationOut.model_validate(r) for r in rows], next_cursor=next_cursor
    )


@router.post("/notifications/{notification_id}/read", tags=["notifications"])
async def read_notification(
    notification_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> NotificationOut:
    return NotificationOut.model_validate(
        await activity_service.mark_read(session, user.id, notification_id)
    )


@router.post("/notifications/read-all", status_code=204, tags=["notifications"])
async def read_all_notifications(user: CurrentUser, session: SessionDep) -> Response:
    await activity_service.mark_all_read(session, user.id)
    return Response(status_code=204)


@router.get("/notifications/preferences", tags=["notifications"])
async def get_preferences(user: CurrentUser, session: SessionDep) -> dict[str, Preference]:
    rows = await activity_service.get_preferences(session, user.id)
    return {kind: Preference.model_validate(v) for kind, v in rows.items()}


@router.put("/notifications/preferences", tags=["notifications"])
async def put_preferences(
    body: dict[str, PreferencePatch], user: CurrentUser, session: SessionDep
) -> dict[str, Preference]:
    changes = {k: v.model_dump(exclude_none=True) for k, v in body.items()}
    rows = await activity_service.set_preferences(session, user.id, changes)
    return {kind: Preference.model_validate(v) for kind, v in rows.items()}

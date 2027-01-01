import hmac

from fastapi import APIRouter, Header, Request, Response

from app.api.deps import SessionDep, SettingsDep
from app.core.errors import AppError
from app.repositories import queue as queue_repo

router = APIRouter(tags=["operations"])


@router.get("/metrics", include_in_schema=False)
async def metrics(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    authorization: str = Header(default=""),
) -> Response:
    if not settings.metrics_token:
        raise AppError(404, "not_found", "Not Found")
    if not hmac.compare_digest(authorization.encode(), f"Bearer {settings.metrics_token}".encode()):
        raise AppError(401, "not_authenticated", "A metrics token is required")
    waiting, failed, oldest = await queue_repo.depth(session)
    text = request.app.state.metrics.render(
        {
            "rune_queue_waiting_jobs": waiting,
            "rune_queue_failed_jobs": failed,
            "rune_queue_oldest_seconds": oldest,
        }
    )
    return Response(text, media_type="text/plain; version=0.0.4")

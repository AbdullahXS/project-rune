"""Which optional services this server has. The UI says "not configured", never fakes it."""

from fastapi import APIRouter

from app.api.deps import SettingsDep
from app.schemas.activity import Capabilities

router = APIRouter(prefix="/capabilities", tags=["capabilities"])


@router.get("")
async def get_capabilities(settings: SettingsDep) -> Capabilities:
    return Capabilities(
        email=settings.email_configured,
        billing=False,
        storage=settings.storage_backend,
        max_upload_bytes=settings.max_upload_bytes,
    )

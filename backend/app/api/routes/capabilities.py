"""Which optional services this server has. The UI says "not configured", never fakes it."""

from fastapi import APIRouter

from app.api.deps import SessionDep, SettingsDep
from app.core.push_crypto import public_key
from app.repositories import security as security_repo
from app.schemas.activity import Capabilities, Legal

router = APIRouter(prefix="/capabilities", tags=["capabilities"])


@router.get("")
async def get_capabilities(settings: SettingsDep, session: SessionDep) -> Capabilities:
    # A new server lets its first person in, whatever is set.
    first = settings.sign_ups != "open" and not await security_repo.anybody(session)
    return Capabilities(
        email=settings.email_configured,
        billing=settings.billing_configured,
        storage=settings.storage_backend,
        max_upload_bytes=settings.max_upload_bytes,
        deleted_keep_days=settings.deleted_keep_days,
        publishing=bool(settings.publish_url),
        sign_ups="open" if first else settings.sign_ups,
        sign_up_domains=sorted(settings.sign_up_domain_set),
        legal=Legal(
            privacy=settings.privacy_url, terms=settings.terms_url, contact=settings.contact
        ),
        app_url=settings.public_app_url.rstrip("/"),
        push_key=public_key(settings.vapid_private_key) if settings.vapid_private_key else None,
    )

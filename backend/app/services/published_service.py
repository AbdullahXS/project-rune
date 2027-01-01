"""What a visitor of a published site can do: read it, enter its password, report it.

Nothing about visitors is recorded. Rate limits are keyed by a keyed hash of the address,
which is discarded with the window.
"""

import hashlib
import hmac
import re
import time
import uuid
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.crypto import derive_key
from app.core.errors import AppError
from app.core.security import verify_password
from app.models import Publication, PublicationReport
from app.repositories import publications as publication_repo
from app.services import access, site_files, site_forms
from app.services.security_events import security_event
from app.storage import Storage

ACCESS_SECONDS = 12 * 3600
MAX_OPEN_REPORTS = 100


@dataclass(frozen=True)
class Page:
    data: bytes
    mime: str
    etag: str
    path: str
    # A film is not read here but sent from its place in the storage, whole or in parts.
    stored: tuple[str, int] | None = None


def address_key(settings: Settings, address: str) -> str:
    digest = hmac.new(derive_key(settings, "publish-visitor"), address.encode(), hashlib.sha256)
    return digest.hexdigest()[:24]


def _sign(settings: Settings, site: Publication, expires: int) -> str:
    message = f"{site.id}|{site.password_version}|{expires}".encode()
    return hmac.new(derive_key(settings, "publish-access"), message, hashlib.sha256).hexdigest()


def has_access(settings: Settings, site: Publication, cookie: str | None) -> bool:
    if site.password_hash is None:
        return True
    expires, _, signature = (cookie or "").partition(".")
    if not re.fullmatch(r"[0-9]{1,12}", expires) or int(expires) < time.time():
        return False
    return hmac.compare_digest(_sign(settings, site, int(expires)).encode(), signature.encode())


async def find(session: AsyncSession, name: str) -> Publication:
    return await access.authorize_published(session, name)


async def read(
    session: AsyncSession, storage: Storage, site: Publication, path: str, origin: str
) -> Page:
    """A file of the version on show. The path is only ever looked up, never a place on disk."""
    version = await publication_repo.version(session, site.id, site.live_number or 0)
    if version is None:
        raise access.not_found("Page not found")
    path = path or version.home
    found = await publication_repo.file(session, version.id, path)
    if found is None:
        raise access.not_found("Page not found")
    blob, _ = found
    mime = site_files.TYPES[path.rsplit(".", 1)[-1]]
    etag = blob.sha256[:32]
    if mime.startswith("video/"):
        return Page(b"", mime, f'"{etag}"', path, (blob.storage_key, blob.bytes))
    data = await storage.get(blob.storage_key)
    if mime.startswith("text/html"):
        full = site_files.with_address(data, f"{origin}/{site.name}/")
        if full != data:
            # The page changes with its address.
            data, etag = full, f"{etag}-{site.name}"
    return Page(data, mime, f'"{etag}"', path)


async def form(
    session: AsyncSession, site: Publication, key: str
) -> tuple[site_forms.Form, str] | None:
    """A form of the version on show, and the page a message to it is filed under."""
    version = await publication_repo.version(session, site.id, site.live_number or 0)
    found = version and version.forms.get(key)
    if not found:
        return None
    definition = site_forms.Form.model_validate(found["form"])
    return definition, found["page"]


def grant(settings: Settings, site: Publication, password: str) -> str | None:
    """The cookie that opens a protected site, or None for a wrong password."""
    if site.password_hash is None or not verify_password(site.password_hash, password)[0]:
        return None
    expires = int(time.time()) + ACCESS_SECONDS
    return f"{expires}.{_sign(settings, site, expires)}"


async def report(session: AsyncSession, site: Publication, reason: str) -> None:
    reason = reason.strip().replace("\x00", "")
    if not reason:
        raise AppError(422, "empty_report", "Say what is wrong")
    if await publication_repo.open_reports(session, site.id) >= MAX_OPEN_REPORTS:
        return  # already plainly waiting for the operator
    # Not read back: the publishing server may leave a report, not read what is in one.
    session.add(
        PublicationReport(
            id=uuid.uuid4(), org_id=site.org_id, publication_id=site.id, reason=reason[:1000]
        )
    )
    await session.flush()
    security_event("publication_reported", publication_id=site.id)

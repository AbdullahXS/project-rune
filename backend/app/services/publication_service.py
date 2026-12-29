"""Publishing a project as a website: publish, publish again, restore, settings, unpublish."""

import asyncio
import hashlib
import re
import secrets
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import Settings
from app.core.errors import AppError
from app.models import Project, Publication, PublicationVersion, PublishedFile
from app.repositories import base as repo
from app.repositories import publications as publication_repo
from app.repositories import visitors as visitor_repo
from app.services import access, asset_service, media, site_files
from app.services.activity_service import record_activity
from app.services.security_events import security_event
from app.storage import Storage

NAME = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])\Z")  # `$` would allow a line break
RESERVED = frozenset(
    """
    about abuse account admin administrator api app assets auth billing blog dashboard dev docs
    download files fonts health help login logout mail metrics official password payment privacy
    report robots root rune secure security share signin signup sites static status studio support
    system terms test verify www
    """.split()  # noqa: SIM905
)
# From this exporter on, pictures are cut to what is shown and hold no camera notes.
CLEAN_EXPORTER = 1
PASSWORD_MIN = 8
PASSWORD_MAX = 128


def require_configured(settings: Settings) -> str:
    if not settings.publish_origin:
        raise AppError(409, "publishing_not_configured", "Publishing is not set up on this server")
    return settings.publish_origin


def check_name(name: str) -> str:
    if not NAME.match(name) or "--" in name:
        raise AppError(
            422, "invalid_name", "Use 3 to 40 lower-case letters, digits and single hyphens"
        )
    if name in RESERVED:
        raise AppError(422, "reserved_name", "That address is reserved")
    return name


async def _password_hash(password: str) -> str:
    if not PASSWORD_MIN <= len(password) <= PASSWORD_MAX:
        raise AppError(
            422, "weak_password", f"Use at least {PASSWORD_MIN} characters for the password"
        )
    return await asyncio.to_thread(security.hash_password, password)


async def _set_password(site: Publication, password: str) -> None:
    """Empty removes it. Every change ends the access given under the old one."""
    site.password_hash = await _password_hash(password) if password else None
    site.password_version += 1


async def reachable(settings: Settings) -> bool:
    return await _reachable(settings)


async def _reachable(settings: Settings) -> bool:
    """Whether the publishing server answers now. Its address is the operator's, never a user's."""
    base = (settings.publish_check_url or settings.publish_origin or "").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=2) as client:
            found = await client.get(
                f"{base}/_health", headers={"Host": settings.publish_host or ""}
            )
        return found.status_code == 200
    except (httpx.HTTPError, ValueError):
        return False


async def _status(
    session: AsyncSession, settings: Settings, site: Publication | None
) -> dict[str, Any]:
    out: dict[str, Any] = {"configured": bool(settings.publish_origin), "site": None}
    if site is None:
        return out
    versions = await publication_repo.versions(session, site.id)
    names = await publication_repo.user_names(
        session,
        {i for i in [site.published_by, site.unpublished_by] if i}
        | {v.created_by for v in versions if v.created_by},
    )
    older = [v.id for v in versions if v.exporter < CLEAN_EXPORTER]
    risky = await publication_repo.with_pictures(session, older) if older else set()
    origin = settings.publish_origin
    if site.blocked_at:
        state = "blocked"
    elif site.live_number is None:
        state = "off"
    else:
        state = "up" if origin and await _reachable(settings) else "unreachable"
    out["site"] = {
        "name": site.name,
        "address": f"{origin}/{site.name}/" if origin else None,
        "state": state,
        "password": site.password_hash is not None,
        "indexable": site.indexable,
        "count_visits": site.count_visits,
        "message_days": site.message_days,
        "published_at": site.published_at,
        "published_by": names.get(site.published_by, ""),
        "unpublished_at": site.unpublished_at,
        "unpublished_by": names.get(site.unpublished_by, ""),
        "reports": await publication_repo.open_reports(session, site.id),
        "versions": [
            {
                "number": v.number,
                "created_at": v.created_at,
                "created_by": names.get(v.created_by, ""),
                "bytes": v.bytes,
                "live": v.number == site.live_number,
                "before_repair": v.id in risky,
            }
            for v in versions
        ],
    }
    return out


async def status(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, project_id: uuid.UUID
) -> dict[str, Any]:
    await access.authorize_publishing(session, user_id, project_id, change=False)
    return await _status(session, settings, await publication_repo.of_project(session, project_id))


async def _log(
    session: AsyncSession,
    user_id: uuid.UUID,
    project: Project,
    site: Publication,
    verb: str,
    **more: int,
) -> None:
    security_event(verb.replace(".", "_"), user_id=user_id, publication_id=site.id)
    if project.org_id is not None:
        await record_activity(
            session,
            org_id=project.org_id,
            actor_id=user_id,
            verb=verb,
            object_type="project",
            object_id=project.id,
            workspace_id=project.workspace_id,
            meta={"name": project.name, **more},
        )


def _go_live(site: Publication, number: int, user_id: uuid.UUID) -> None:
    site.live_number = number
    site.published_at, site.published_by = datetime.now(UTC), user_id
    site.unpublished_at, site.unpublished_by = None, None


def _refuse_blocked(site: Publication) -> None:
    if site.blocked_at:
        raise AppError(409, "publication_blocked", "This address was taken down by the operator")


async def _flush_name(session: AsyncSession) -> None:
    try:
        await session.flush()
    except IntegrityError as exc:
        raise AppError(409, "name_taken", "That address is taken") from exc


async def publish(
    session: AsyncSession,
    settings: Settings,
    storage: Storage,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    archive: bytes,
    *,
    home: str,
    name: str | None,
    password: str | None,
    indexable: bool | None,
    exporter: int = 0,
) -> dict[str, Any]:
    """`password` and `indexable` left out keep what the site has; "" removes the password.
    `exporter` is only told to the people who publish: every upload is cleaned the same."""
    require_configured(settings)
    project, _ = await access.authorize_publishing(session, user_id, project_id, change=True)
    site = await publication_repo.of_project(session, project_id, for_update=True)
    if site is not None:
        _refuse_blocked(site)
    built = await asyncio.to_thread(
        site_files.read_site,
        archive,
        home,
        max_bytes=settings.publish_max_bytes,
        max_files=settings.publish_max_files,
    )
    files = built.files
    if site is None:
        chosen = check_name(name) if name else f"p-{secrets.token_hex(8)}"
        site = Publication(org_id=project.org_id, project_id=project.id, name=chosen)
        session.add(site)
        await _flush_name(session)
    elif name and name != site.name:
        site.name = check_name(name)
        await _flush_name(session)
    if password is not None:
        await _set_password(site, password)
    if indexable is not None:
        site.indexable = indexable

    versions = await publication_repo.versions(session, site.id)
    site.last_number += 1
    version = await repo.add(
        session,
        PublicationVersion(
            org_id=project.org_id,
            publication_id=site.id,
            number=site.last_number,
            home=home,
            bytes=sum(len(f.data) for f in files),
            exporter=exporter,
            forms={
                key: {"form": form.model_dump(), "page": page}
                for key, (form, page) in built.forms.items()
            },
            created_by=user_id,
        ),
    )
    for file in files:
        stored = await asset_service.store_blob(
            session,
            storage,
            media.ProcessedFile(file.data, file.mime, hashlib.sha256(file.data).hexdigest()),
            org_id=project.org_id,
            user_id=project.owner_id,
        )
        session.add(
            PublishedFile(
                org_id=project.org_id, version_id=version.id, path=file.path, blob_id=stored.id
            )
        )
    _go_live(site, version.number, user_id)
    # The oldest go; their files are collected once nothing else refers to them.
    old = [v.id for v in versions[settings.publish_versions_kept - 1 :]]
    if old:
        await publication_repo.delete_versions(session, old)
    await _log(session, user_id, project, site, "project.published")
    await session.flush()
    return await _status(session, settings, site)


async def _own_site(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID
) -> tuple[Project, Publication]:
    project, _ = await access.authorize_publishing(session, user_id, project_id, change=True)
    site = await publication_repo.of_project(session, project_id, for_update=True)
    if site is None:
        raise access.not_found("This project has not been published")
    return project, site


async def change(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    *,
    name: str | None,
    password: str | None,
    indexable: bool | None,
    count_visits: bool | None = None,
    message_days: int | None = None,
) -> dict[str, Any]:
    """Takes effect on the next request to the site."""
    _, site = await _own_site(session, user_id, project_id)
    if name and name != site.name:
        site.name = check_name(name)
        await _flush_name(session)
    if password is not None:
        await _set_password(site, password)
    if indexable is not None:
        site.indexable = indexable
    if count_visits is not None:
        site.count_visits = count_visits
    if message_days is not None:
        site.message_days = message_days
    await session.flush()
    return await _status(session, settings, site)


async def restore(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    number: int,
) -> dict[str, Any]:
    require_configured(settings)
    project, site = await _own_site(session, user_id, project_id)
    _refuse_blocked(site)
    if await publication_repo.version(session, site.id, number) is None:
        raise access.not_found("That version is not kept any more")
    _go_live(site, number, user_id)
    await _log(session, user_id, project, site, "project.published")
    await session.flush()
    return await _status(session, settings, site)


async def delete_version(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    number: int,
) -> dict[str, Any]:
    """Its files go with the next clean-up, unless something else uses them. Like taking a site
    down, this works without a publishing address."""
    project, site = await _own_site(session, user_id, project_id)
    version = await publication_repo.version(session, site.id, number)
    if version is None:
        raise access.not_found("That version is not kept any more")
    if number == site.live_number:
        raise AppError(
            409, "version_on_show", "This version is on show. Publish or restore another"
        )
    await publication_repo.delete_versions(session, [version.id])
    await _log(session, user_id, project, site, "project.version_deleted", number=number)
    await session.flush()
    return await _status(session, settings, site)


async def unpublish(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, project_id: uuid.UUID
) -> dict[str, Any]:
    """Needs no configuration: taking a site down must always work."""
    project, site = await _own_site(session, user_id, project_id)
    if site.live_number is not None:
        await take_off(session, site, user_id)
        await _log(session, user_id, project, site, "project.unpublished")
    return await _status(session, settings, site)


async def take_off(session: AsyncSession, site: Publication, user_id: uuid.UUID) -> None:
    site.live_number = None
    site.unpublished_at, site.unpublished_by = datetime.now(UTC), user_id
    await session.flush()


async def project_deleted(session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID) -> None:
    """A deleted project's site goes off, and stays off if the project comes back."""
    site = await publication_repo.of_project(session, project_id, for_update=True)
    if site is not None and site.live_number is not None:
        await take_off(session, site, user_id)


async def project_moved(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, org_id: uuid.UUID
) -> None:
    """A personal project joining an organisation keeps its address but goes off the web: its
    kept versions are the person's own files, and publishing is now the organisation's to do."""
    site = await publication_repo.of_project(session, project_id, for_update=True)
    if site is None:
        return
    if site.live_number is not None:
        await take_off(session, site, user_id)
    kept = [v.id for v in await publication_repo.versions(session, site.id)]
    await publication_repo.delete_versions(session, kept)
    await publication_repo.set_reports_org(session, site.id, org_id)
    await visitor_repo.set_org(session, site.id, org_id)
    site.org_id = org_id
    await session.flush()

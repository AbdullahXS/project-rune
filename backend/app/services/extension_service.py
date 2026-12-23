"""Installing and running catalogue extensions. The server never executes extension code; it
hands the package to a sandboxed browser frame and issues narrow, short-lived tokens."""

import json
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.crypto import decrypt, encrypt
from app.core.errors import AppError
from app.models import ExtensionInstall
from app.repositories import base as repo
from app.repositories import platform as platform_repo
from app.schemas.extension import ConfigField, Manifest
from app.services import access, entitlements, extension_catalogue, principal
from app.services.access import OrgContext
from app.services.activity_service import record_activity
from app.services.security_events import security_event
from app.services.semver import satisfies


def compatible(manifest: Manifest) -> bool:
    return satisfies(extension_catalogue.APP_VERSION, manifest.appVersion)


async def _log(
    session: AsyncSession, ctx: OrgContext, install: ExtensionInstall, verb: str
) -> None:
    await record_activity(
        session,
        org_id=ctx.org_id,
        actor_id=ctx.user_id,
        verb=verb,
        object_type="extension",
        object_id=install.id,
        meta={"extension": install.extension_id, "version": install.version},
    )
    security_event(
        "extension_changed", org_id=ctx.org_id, user_id=ctx.user_id, install_id=install.id,
        change=verb,
    )  # fmt: skip


def view(settings: Settings, install: ExtensionInstall) -> dict[str, Any]:
    entry = extension_catalogue.available(settings, install.extension_id, install.version)
    latest = extension_catalogue.available(settings, install.extension_id)
    secrets_set = []
    if install.secrets:
        secrets_set = sorted(json.loads(decrypt(settings, "extension", install.secrets)))
    return {
        "id": install.id,
        "extension_id": install.extension_id,
        "version": install.version,
        "permissions": install.permissions,
        "enabled": install.enabled,
        "available": entry is not None,  # false: withdrawn from the catalogue
        "update": latest.manifest.version
        if latest and latest.manifest.version != install.version
        else None,
        "manifest": entry.manifest if entry else None,
        "config": install.config,
        "secrets_set": secrets_set,
    }


async def catalogue(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[dict[str, Any]]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    newest = {e.manifest.identifier: e for e in extension_catalogue.entries(settings)}
    installed = {
        i.extension_id: i.version for i in await repo.list_in_org(session, ExtensionInstall, org_id)
    }
    return [
        {
            "manifest": e.manifest,
            "sha256": e.sha256,
            "compatible": compatible(e.manifest),
            "installed_version": installed.get(identifier),
        }
        for identifier, e in sorted(newest.items())
    ]


async def list_installed(
    session: AsyncSession, settings: Settings, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[dict[str, Any]]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    rows = await repo.list_in_org(session, ExtensionInstall, org_id)
    return [view(settings, r) for r in rows]


async def _admin(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> OrgContext:
    return await access.authorize_org(session, user_id, org_id, "admin")


async def _installed(
    session: AsyncSession, org_id: uuid.UUID, extension_id: str
) -> ExtensionInstall:
    row = await platform_repo.install_of(session, org_id, extension_id)
    if row is None:
        raise access.not_found("Extension not installed")
    return row


def _entry(settings: Settings, extension_id: str) -> extension_catalogue.Entry:
    entry = extension_catalogue.available(settings, extension_id)
    if entry is None:
        raise access.not_found("Extension not found")
    if not compatible(entry.manifest):
        raise AppError(
            409,
            "incompatible_extension",
            "This extension needs a different version of the application",
            {
                "needs": entry.manifest.appVersion,
                "have": extension_catalogue.APP_VERSION,
            },
        )
    return entry


def _consent(manifest: Manifest, accepted: list[str]) -> None:
    if set(accepted) != set(manifest.permissions):
        raise AppError(
            409,
            "consent_required",
            "Review and accept the permissions this extension asks for",
            {"permissions": manifest.permissions},
        )


async def install(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    extension_id: str,
    accepted: list[str],
) -> dict[str, Any]:
    ctx = await _admin(session, user_id, org_id)
    entry = _entry(settings, extension_id)
    _consent(entry.manifest, accepted)
    if await platform_repo.install_of(session, org_id, extension_id):
        raise AppError(409, "already_installed", "This extension is already installed")
    await entitlements.require_room(session, org_id, "extensions")
    defaults = {f.key: f.default for f in entry.manifest.configuration if f.default is not None}
    row = await repo.add(
        session,
        ExtensionInstall(
            org_id=org_id,
            extension_id=extension_id,
            version=entry.manifest.version,
            permissions=entry.manifest.permissions,
            config=defaults,
            installed_by=user_id,
        ),
    )
    await _log(session, ctx, row, "extension.installed")
    return view(settings, row)


async def update_version(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    extension_id: str,
    accepted: list[str] | None,
) -> dict[str, Any]:
    ctx = await _admin(session, user_id, org_id)
    row = await _installed(session, org_id, extension_id)
    entry = _entry(settings, extension_id)
    if set(entry.manifest.permissions) - set(row.permissions):
        _consent(entry.manifest, accepted or [])  # asks for more: ask the admin again
    await repo.update(
        session,
        row,
        {
            "version": entry.manifest.version,
            "permissions": entry.manifest.permissions,
            "updated_at": datetime.now(UTC),
        },
    )
    await _log(session, ctx, row, "extension.updated")
    return view(settings, row)


async def set_enabled(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    extension_id: str,
    enabled: bool,
) -> dict[str, Any]:
    ctx = await _admin(session, user_id, org_id)
    row = await _installed(session, org_id, extension_id)
    await repo.update(session, row, {"enabled": enabled, "updated_at": datetime.now(UTC)})
    await _log(session, ctx, row, "extension.enabled" if enabled else "extension.disabled")
    return view(settings, row)


async def uninstall(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, extension_id: str
) -> None:
    ctx = await _admin(session, user_id, org_id)
    row = await _installed(session, org_id, extension_id)
    await _log(session, ctx, row, "extension.uninstalled")
    await repo.delete(session, row)


def _typed(field: ConfigField, value: Any) -> bool:
    if field.type == "boolean":
        return isinstance(value, bool)
    if field.type == "number":
        return isinstance(value, int | float) and not isinstance(value, bool)
    if not isinstance(value, str) or len(value) > 2000:
        return False
    return field.type != "select" or value in field.options


async def configure(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    extension_id: str,
    values: dict[str, Any],
) -> dict[str, Any]:
    """Omitted keys are unchanged; null clears one. Secrets are stored encrypted."""
    ctx = await _admin(session, user_id, org_id)
    row = await _installed(session, org_id, extension_id)
    entry = extension_catalogue.available(settings, extension_id, row.version)
    if entry is None:
        raise access.not_found("Extension not found")
    fields = {f.key: f for f in entry.manifest.configuration}
    config = dict(row.config)
    secrets = json.loads(decrypt(settings, "extension", row.secrets)) if row.secrets else {}
    for key, value in values.items():
        field = fields.get(key)
        if field is None or (value is not None and not _typed(field, value)):
            raise AppError(422, "invalid_config", "That setting is not valid", {"key": key})
        target = secrets if field.type == "secret" else config
        if value is None:
            target.pop(key, None)
        else:
            target[key] = value
    missing = [
        f.key
        for f in fields.values()
        if f.required and f.key not in (secrets if f.type == "secret" else config)
    ]
    if missing:
        raise AppError(422, "invalid_config", "Required settings are missing", {"keys": missing})
    sealed = encrypt(settings, "extension", json.dumps(secrets)) if secrets else None
    await repo.update(
        session, row, {"config": config, "secrets": sealed, "updated_at": datetime.now(UTC)}
    )
    await _log(session, ctx, row, "extension.configured")
    return view(settings, row)


async def _usable(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    extension_id: str,
) -> tuple[ExtensionInstall, extension_catalogue.Entry]:
    await access.authorize_org(session, user_id, org_id, "viewer")
    row = await _installed(session, org_id, extension_id)
    entry = extension_catalogue.available(settings, extension_id, row.version)
    if entry is None:
        raise AppError(410, "extension_withdrawn", "This extension has been withdrawn")
    if not row.enabled:
        raise AppError(409, "extension_disabled", "This extension is switched off")
    return row, entry


async def issue_token(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    extension_id: str,
) -> dict[str, Any]:
    """Acts as the person who opened it, narrowed to what the admin accepted."""
    row, _ = await _usable(session, settings, user_id, org_id, extension_id)
    token, expires = principal.extension_token(settings, row.id, org_id, user_id)
    return {
        "token": token,
        "expires_at": expires,
        "permissions": row.permissions,
        "config": row.config,
    }


async def package(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    extension_id: str,
) -> dict[str, Any]:
    _, entry = await _usable(session, settings, user_id, org_id, extension_id)
    return {
        "html": extension_catalogue.package_bytes(entry).decode("utf-8"),
        "sha256": entry.sha256,
    }

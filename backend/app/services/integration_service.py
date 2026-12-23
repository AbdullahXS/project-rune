"""Outgoing integrations: chat webhooks, S3-compatible export, and sign-in settings.

None needs an account of ours. Everything leaves through app.core.outbound.
"""

import json
import uuid
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote, urlsplit

from botocore.auth import S3SigV4Auth
from botocore.awsrequest import AWSRequest
from botocore.credentials import Credentials
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import outbound
from app.core.config import Settings
from app.core.crypto import decrypt, encrypt
from app.core.errors import AppError
from app.models import Blob, Delivery, Integration, Organisation
from app.repositories import base as repo
from app.repositories import platform as platform_repo
from app.services import access, events, queue
from app.services.access import OrgContext
from app.services.activity_service import record_activity
from app.storage import create_storage

KINDS = ("slack", "teams", "discord", "s3_export", "oidc")
CHAT = ("slack", "teams", "discord")
# Well inside the queue's five-minute lock, so a slow upload is never picked up a second time.
UPLOAD_TIMEOUT = 240.0
# The settings that decide who receives, or is authenticated with, the stored secret.
DESTINATIONS = {"oidc": ("issuer",), "s3_export": ("endpoint",)}


def _chat_host_allowed(kind: str, url: str) -> bool:
    host, _, path = outbound.check_url(url)
    if kind == "slack":
        return host == "hooks.slack.com" and path.startswith("/services/")
    if kind == "teams":
        return host.endswith((".webhook.office.com", ".logic.azure.com"))
    return host in ("discord.com", "discordapp.com") and path.startswith("/api/webhooks/")


async def _authorize(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, kind: str
) -> OrgContext:
    # Whoever controls sign-in can sign in as members, so only an owner may.
    return await access.authorize_org(
        session, user_id, org_id, "owner" if kind == "oidc" else "admin"
    )


def view(kind: str, row: Integration | None) -> dict[str, Any]:
    if row is None:
        return {
            "kind": kind,
            "configured": False,
            "enabled": False,
            "config": {},
            "events": [],
            "last_success_at": None,
            "last_error": "",
        }
    return {
        "kind": kind,
        "configured": True,
        "enabled": row.enabled,
        "config": row.config,
        "events": row.events,
        "last_success_at": row.last_success_at,
        "last_error": row.last_error,
    }


async def list_integrations(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID
) -> list[dict[str, Any]]:
    await access.authorize_org(session, user_id, org_id, "admin")
    rows = {r.kind: r for r in await repo.list_in_org(session, Integration, org_id)}
    return [view(kind, rows.get(kind)) for kind in KINDS]


async def _store(
    session: AsyncSession,
    ctx: OrgContext,
    kind: str,
    config: dict[str, Any],
    secret: str | None,
    wanted: list[str],
    enabled: bool,
) -> dict[str, Any]:
    row = await platform_repo.integration(session, ctx.org_id, kind)
    if row is None and secret is None:
        raise AppError(422, "secret_required", "The secret is needed the first time")
    # A stored secret is never pointed somewhere new by someone who does not know it.
    names = DESTINATIONS.get(kind, ())
    moved = [n for n in names if row is not None and row.config.get(n) != config[n]]
    if moved and secret is None:
        raise AppError(
            422,
            "secret_required",
            "Enter the secret again when changing where it is sent",
            {"changed": moved},
        )
    values: dict[str, Any] = {
        "config": config,
        "events": wanted,
        "enabled": enabled,
        "last_error": "",
        "updated_at": datetime.now(UTC),
    }
    if secret is not None:
        values["secret"] = secret
    if row is None:
        row = await repo.add(
            session,
            Integration(org_id=ctx.org_id, kind=kind, created_by=ctx.user_id, **values),
        )
    else:
        await repo.update(session, row, values)
    await record_activity(
        session,
        org_id=ctx.org_id,
        actor_id=ctx.user_id,
        verb="integration.configured",
        object_type="integration",
        object_id=row.id,
        meta={"kind": kind},
    )
    return view(kind, row)


async def configure_chat(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    kind: str,
    url: str | None,
    wanted: list[str],
    enabled: bool,
) -> dict[str, Any]:
    ctx = await _authorize(session, user_id, org_id, kind)
    if bad := sorted(set(wanted) - set(events.CHAT_EVENTS)):
        raise AppError(422, "unknown_event", "Unknown event", bad)
    sealed = None
    if url is not None:
        try:
            allowed = _chat_host_allowed(kind, url)
        except outbound.BlockedAddress:
            allowed = False
        if not allowed:
            raise AppError(422, "blocked_address", f"That is not a {kind} incoming-webhook URL")
        sealed = encrypt(settings, "integration", url)
    return await _store(session, ctx, kind, {}, sealed, sorted(set(wanted)), enabled)


async def configure_s3(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    values: dict[str, Any],
) -> dict[str, Any]:
    ctx = await _authorize(session, user_id, org_id, "s3_export")
    enabled, secret = values.pop("enabled"), values.pop("secret_access_key")
    try:
        _, _, path = outbound.check_url(values["endpoint"])
    except outbound.BlockedAddress as exc:
        raise AppError(422, "blocked_address", str(exc)) from exc
    if path != "/":
        raise AppError(422, "validation_error", "The endpoint must not have a path")
    values["endpoint"] = values["endpoint"].rstrip("/")
    sealed = None if secret is None else encrypt(settings, "integration", secret)
    return await _store(session, ctx, "s3_export", values, sealed, [], enabled)


async def configure_oidc(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    values: dict[str, Any],
) -> dict[str, Any]:
    ctx = await _authorize(session, user_id, org_id, "oidc")
    enabled, secret = values.pop("enabled"), values.pop("client_secret")
    try:
        outbound.check_url(values["issuer"])
    except outbound.BlockedAddress as exc:
        raise AppError(422, "blocked_address", str(exc)) from exc
    domains = sorted({d.strip().lower().lstrip("@") for d in values["domains"]})
    if any("." not in d or "@" in d or len(d) > 253 for d in domains):
        raise AppError(422, "validation_error", "Domains look like example.com")
    values["domains"] = domains
    sealed = None if secret is None else encrypt(settings, "integration", secret)
    return await _store(session, ctx, "oidc", values, sealed, [], enabled)


async def remove(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, kind: str) -> None:
    ctx = await _authorize(session, user_id, org_id, kind)
    row = await platform_repo.integration(session, org_id, kind)
    if row is None:
        raise access.not_found("Integration not configured")
    await record_activity(
        session,
        org_id=ctx.org_id,
        actor_id=ctx.user_id,
        verb="integration.removed",
        object_type="integration",
        object_id=row.id,
        meta={"kind": kind},
    )
    await repo.delete(session, row)


def chat_body(kind: str, text: str) -> bytes:
    """User text must not become markup, links or mentions in the channel."""
    if kind == "discord":
        body: dict[str, Any] = {"content": text[:1900], "allowed_mentions": {"parse": []}}
    else:
        clean = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        body = {"text": clean}
    return json.dumps(body).encode()


async def _post_chat(settings: Settings, kind: str, sealed: str, text: str) -> str:
    """An error message, empty on success."""
    url = decrypt(settings, "integration", sealed)
    try:
        if not _chat_host_allowed(kind, url):
            return "address not allowed"
        reply = await outbound.request(
            "POST", url, headers={"Content-Type": "application/json"},
            content=chat_body(kind, text),
        )  # fmt: skip
    except outbound.BlockedAddress as exc:
        return str(exc)
    except Exception as exc:  # timeouts, TLS and connection errors
        return type(exc).__name__
    return "" if 200 <= reply.status < 300 else f"HTTP {reply.status}"


async def s3_put(
    settings: Settings,
    config: dict[str, Any],
    sealed: str,
    key: str,
    content: Any,
    length: int,
) -> str:
    """Path-style PUT with a SigV4 signature. An error message, empty on success."""
    url = f"{config['endpoint']}/{config['bucket']}/{quote(config['prefix'] + key)}"
    credentials = Credentials(config["access_key_id"], decrypt(settings, "integration", sealed))
    request = AWSRequest(method="PUT", url=url, headers={"Host": urlsplit(url).netloc})
    request.context["payload_signing_enabled"] = False  # streamed; TLS protects the body
    S3SigV4Auth(credentials, "s3", config["region"]).add_auth(request)
    headers = {k: v for k, v in request.headers.items() if k.lower() != "host"}
    headers["Content-Length"] = str(length)
    try:
        reply = await outbound.request(
            "PUT", url, headers=headers, content=content, seconds=UPLOAD_TIMEOUT
        )
    except outbound.BlockedAddress as exc:
        return str(exc)
    except Exception as exc:
        return type(exc).__name__
    return "" if 200 <= reply.status < 300 else f"HTTP {reply.status}"


async def test_integration(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    kind: str,
) -> dict[str, Any]:
    """Really calls the other side and reports what happened."""
    await _authorize(session, user_id, org_id, kind)
    row = await platform_repo.integration(session, org_id, kind)
    if row is None:
        raise AppError(409, "not_configured", "This integration is not configured")
    await session.commit()  # no connection is held while the other side answers
    if kind in CHAT:
        error = await _post_chat(settings, kind, row.secret, "Test message from Rune")
    elif kind == "s3_export":
        data = b"Rune can write here.\n"
        error = await s3_put(settings, row.config, row.secret, "rune-test.txt", data, len(data))
    else:
        from app.services import oidc_service  # imports this module's neighbours

        error = await oidc_service.check_provider(row.config["issuer"])
    await access.set_tenant(session, org_id)
    await repo.update(
        session,
        row,
        {"last_error": error} | ({} if error else {"last_success_at": datetime.now(UTC)}),
    )
    return {"ok": not error, "error": error}


async def queue_export(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, delivery_id: uuid.UUID
) -> None:
    await _authorize(session, user_id, org_id, "s3_export")
    if await platform_repo.integration(session, org_id, "s3_export") is None:
        raise AppError(409, "not_configured", "S3 export is not configured")
    delivery = await repo.get_in_org(session, Delivery, org_id, delivery_id)
    if delivery is None:
        raise access.not_found("Delivery not found")
    if delivery.archive_blob_id is None:
        raise AppError(409, "not_ready", "The delivery archive is not built yet")
    await queue.enqueue(session, events.EXPORT_DELIVERY, {"delivery_id": str(delivery.id)})


class IntegrationFailed(RuntimeError):
    pass


async def _record(ctx: queue.JobContext, integration_id: uuid.UUID, error: str) -> None:
    async with ctx.session_factory() as session, session.begin():
        row = await session.get(Integration, integration_id)
        if row is not None:
            row.last_error = error
            if not error:
                row.last_success_at = datetime.now(UTC)
    if error:
        raise IntegrationFailed(error)  # retried with backoff


@queue.handler(events.NOTIFY_CHAT)
async def notify_chat(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    async with ctx.session_factory() as session:
        row = await session.get(Integration, uuid.UUID(payload["integration_id"]))
        if row is None or not row.enabled:
            return
        org = await session.get(Organisation, row.org_id)
        if org is None or org.deleted_at:
            return
        label = events.EVENTS[payload["event"]]
        title = payload.get("title") or ""
        text = f"{org.name}: {label}" + (f" ({title})" if title else "")
    error = await _post_chat(ctx.settings, row.kind, row.secret, text)
    await _record(ctx, row.id, error)


@queue.handler(events.EXPORT_DELIVERY)
async def export_delivery(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    async with ctx.session_factory() as session:
        delivery = await session.get(Delivery, uuid.UUID(payload["delivery_id"]))
        if delivery is None or delivery.archive_blob_id is None:
            return
        row = await platform_repo.integration(session, delivery.org_id, "s3_export")
        if row is None or not row.enabled:
            return
        blob = await session.get(Blob, delivery.archive_blob_id)
    content = create_storage(ctx.settings).stream(blob.storage_key)
    error = await s3_put(
        ctx.settings,
        row.config,
        row.secret,
        f"{delivery.id}/delivery.zip",
        content,
        blob.bytes,
    )
    await _record(ctx, row.id, error)

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import delete, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    ApiKey,
    Client,
    ExtensionInstall,
    IdempotencyKey,
    Integration,
    OidcState,
    SsoIdentity,
    WebhookDelivery,
    WebhookEndpoint,
)


async def key_by_hash(session: AsyncSession, token_hash: str) -> ApiKey | None:
    return await session.scalar(select(ApiKey).where(ApiKey.token_hash == token_hash))


async def install_by_id(
    session: AsyncSession, org_id: uuid.UUID, install_id: uuid.UUID
) -> ExtensionInstall | None:
    return await session.scalar(
        select(ExtensionInstall).where(
            ExtensionInstall.org_id == org_id, ExtensionInstall.id == install_id
        )
    )


async def install_of(
    session: AsyncSession, org_id: uuid.UUID, extension_id: str
) -> ExtensionInstall | None:
    return await session.scalar(
        select(ExtensionInstall).where(
            ExtensionInstall.org_id == org_id, ExtensionInstall.extension_id == extension_id
        )
    )


async def reserve_idempotency(session: AsyncSession, **values: Any) -> uuid.UUID | None:
    """None when the key is taken. Waits for a concurrent holder to commit or roll back."""
    return await session.scalar(
        insert(IdempotencyKey)
        .values(id=uuid.uuid4(), **values)
        .on_conflict_do_nothing()
        .returning(IdempotencyKey.id)
    )


async def idempotency(
    session: AsyncSession, org_id: uuid.UUID, principal_id: uuid.UUID, key: str
) -> IdempotencyKey | None:
    return await session.scalar(
        select(IdempotencyKey).where(
            IdempotencyKey.org_id == org_id,
            IdempotencyKey.principal_id == principal_id,
            IdempotencyKey.key == key,
        )
    )


async def finish_idempotency(
    session: AsyncSession, row_id: uuid.UUID, status: int, response: Any
) -> None:
    await session.execute(
        update(IdempotencyKey)
        .where(IdempotencyKey.id == row_id)
        .values(status=status, response=response)
    )


async def clients_page(
    session: AsyncSession,
    org_id: uuid.UUID,
    only: list[uuid.UUID] | None,
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[Client]:
    stmt = select(Client).where(Client.org_id == org_id)
    if only is not None:
        stmt = stmt.where(Client.id.in_(only))
    if after:
        stmt = stmt.where(tuple_(Client.created_at, Client.id) < tuple_(*after))
    stmt = stmt.order_by(Client.created_at.desc(), Client.id.desc()).limit(limit)
    return list((await session.scalars(stmt)).all())


async def subscribed_endpoints(
    session: AsyncSession, org_id: uuid.UUID, event: str
) -> list[WebhookEndpoint]:
    stmt = select(WebhookEndpoint).where(
        WebhookEndpoint.org_id == org_id,
        WebhookEndpoint.active,
        WebhookEndpoint.events.contains([event]),
    )
    return list((await session.scalars(stmt)).all())


async def subscribed_integrations(
    session: AsyncSession, org_id: uuid.UUID, event: str
) -> list[Integration]:
    stmt = select(Integration).where(
        Integration.org_id == org_id,
        Integration.enabled,
        Integration.events.contains([event]),
    )
    return list((await session.scalars(stmt)).all())


async def integration(session: AsyncSession, org_id: uuid.UUID, kind: str) -> Integration | None:
    return await session.scalar(
        select(Integration).where(Integration.org_id == org_id, Integration.kind == kind)
    )


async def deliveries_page(
    session: AsyncSession,
    org_id: uuid.UUID,
    endpoint_id: uuid.UUID,
    limit: int,
    after: tuple[datetime, uuid.UUID] | None,
) -> list[WebhookDelivery]:
    stmt = select(WebhookDelivery).where(
        WebhookDelivery.org_id == org_id, WebhookDelivery.endpoint_id == endpoint_id
    )
    if after:
        stmt = stmt.where(tuple_(WebhookDelivery.created_at, WebhookDelivery.id) < tuple_(*after))
    stmt = stmt.order_by(WebhookDelivery.created_at.desc(), WebhookDelivery.id.desc())
    return list((await session.scalars(stmt.limit(limit))).all())


async def oidc_state(session: AsyncSession, state_hash: str) -> OidcState | None:
    return await session.scalar(
        select(OidcState).where(OidcState.state_hash == state_hash).with_for_update()
    )


async def sso_identity(
    session: AsyncSession, org_id: uuid.UUID, issuer: str, subject: str
) -> SsoIdentity | None:
    return await session.scalar(
        select(SsoIdentity).where(
            SsoIdentity.org_id == org_id,
            SsoIdentity.issuer == issuer,
            SsoIdentity.subject == subject,
        )
    )


async def purge(session: AsyncSession, now: datetime, keys_before: datetime,
                logs_before: datetime) -> None:  # fmt: skip
    await session.execute(delete(IdempotencyKey).where(IdempotencyKey.created_at < keys_before))
    await session.execute(delete(OidcState).where(OidcState.expires_at < now))
    await session.execute(delete(WebhookDelivery).where(WebhookDelivery.created_at < logs_before))


async def unlink_sso(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(delete(SsoIdentity).where(SsoIdentity.user_id == user_id))

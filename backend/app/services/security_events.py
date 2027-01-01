"""What happened to accounts and access.

`security_event` writes ids to the server's own log: no addresses, tokens, passwords or content.
`record` keeps what the owner of an organisation may read. `signed_in` and `sign_in_failed` keep
what each person may read about their own account, with the network cut short.
"""

import ipaddress
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.logging import get_logger
from app.models import SecurityLog, SignIn
from app.repositories import account as account_repo
from app.repositories import security as security_repo

# Activity that also belongs in the security log. Written once, where activity is written.
WATCHED = frozenset(
    {
        "api_key.created", "api_key.revoked",
        "extension.installed", "extension.updated", "extension.enabled", "extension.disabled",
        "extension.uninstalled", "extension.configured",
        "integration.configured", "integration.removed",
        "invitation.created", "member.joined", "member.updated", "member.removed", "member.left",
        "organisation.created",
        "project.version_deleted",
        "share_link.created",
        "webhook.created", "webhook.updated", "webhook.deleted", "webhook.secret_rotated",
    }
)  # fmt: skip
SIGN_INS_KEPT = timedelta(days=90)
FAILURES_PER_HOUR = 20


def security_event(kind: str, **ids: uuid.UUID | str | int | None) -> None:
    get_logger().info("security", type=kind, **{k: str(v) for k, v in ids.items() if v is not None})


async def record(
    session: AsyncSession,
    org_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    kind: str,
    object_type: str = "organisation",
    object_id: uuid.UUID | None = None,
    meta: dict[str, Any] | None = None,
) -> None:
    """`meta` holds ids, roles and names of settings. Never an address, a token or content."""
    session.add(
        SecurityLog(
            org_id=org_id,
            actor_id=actor_id,
            kind=kind,
            object_type=object_type,
            object_id=object_id,
            meta=meta or {},
        )
    )
    await session.flush()


def network_of(address: str | None) -> str:
    """Enough to recognise a place, not enough to name a household."""
    try:
        ip = ipaddress.ip_address(address or "")
    except ValueError:
        return ""
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return str(ipaddress.ip_network((ip, 24 if ip.version == 4 else 48), strict=False))


def _row(
    session: AsyncSession, user_id: uuid.UUID, method: str, agent: str | None, ok: bool
) -> SignIn:
    return SignIn(
        user_id=user_id,
        ok=ok,
        method=method,
        user_agent=(agent or "")[:400] or None,
        network=session.info.get("network", ""),
    )


async def signed_in(
    session: AsyncSession, user_id: uuid.UUID, method: str, agent: str | None
) -> None:
    session.add(_row(session, user_id, method, agent, True))
    await session.flush()
    for membership, _ in await account_repo.memberships_of(session, user_id):
        if membership.status == "active":  # that, never from where or with what
            await record(
                session, membership.org_id, user_id, "member.signed_in", "user", user_id,
                {"method": method},
            )  # fmt: skip


async def place_known(
    session: AsyncSession, user_id: uuid.UUID, method: str, agent: str | None
) -> None:
    session.add(_row(session, user_id, method, agent, True))
    await session.flush()


async def sign_in_failed(
    session: AsyncSession, user_id: uuid.UUID, method: str, agent: str | None
) -> None:
    """Committed at once: the caller refuses the request, which would undo it."""
    since = datetime.now(UTC) - timedelta(hours=1)
    if await security_repo.failures_since(session, user_id, since) < FAILURES_PER_HOUR:
        session.add(_row(session, user_id, method, agent, False))
    await session.commit()


async def purge(settings: Settings, session: AsyncSession, now: datetime) -> None:
    await security_repo.purge(
        session, now - timedelta(days=settings.security_log_days), now - SIGN_INS_KEPT
    )

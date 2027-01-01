"""Issuing and revoking share links. Only hashes of the tokens are stored."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.config import Settings
from app.core.errors import AppError
from app.email.jobs import app_link, queue_email
from app.models import Delivery, Review, Reviewer, ShareLink
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import review as review_repo
from app.services import access, security_events
from app.services.access import OrgContext
from app.services.activity_service import notify, record_activity
from app.services.security_events import security_event

ALLOWED = {
    "review": ("view", "comment", "approve"),
    "delivery": ("view", "download"),
}


async def issue(
    session: AsyncSession,
    settings: Settings,
    ctx: OrgContext,
    target: Review | Delivery,
    *,
    permissions: list[str],
    expires_in_days: int,
    passcode: str | None = None,
    recipient_name: str = "",
    recipient_email: str = "",
    reviewer_id: uuid.UUID | None = None,
) -> tuple[ShareLink, str, bool]:
    """Returns (link, token, email_queued). The caller has authorised `target`."""
    kind = "review" if isinstance(target, Review) else "delivery"
    wanted = set(permissions)
    if "view" not in wanted or wanted - set(ALLOWED[kind]):
        raise AppError(
            422,
            "bad_permissions",
            f"A {kind} link allows {', '.join(ALLOWED[kind])} and always includes view",
        )
    email = recipient_email.lower()
    if kind == "review" and reviewer_id is None and email and "approve" in wanted:
        # A named recipient who may approve is a reviewer in their own right.
        existing = [r for r in await review_repo.reviewers(session, target.id) if r.email == email]
        reviewer_id = (
            existing[0].id
            if existing
            else (
                await repo.add(
                    session,
                    Reviewer(
                        org_id=ctx.org_id,
                        review_id=target.id,
                        email=email,
                        name=recipient_name or email,
                    ),
                )
            ).id
        )
    token = security.new_url_token()
    link = await repo.add(
        session,
        ShareLink(
            org_id=ctx.org_id,
            workspace_id=target.workspace_id,
            kind=kind,
            review_id=target.id if kind == "review" else None,
            delivery_id=target.id if kind == "delivery" else None,
            token_hash=security.hash_token(token),
            permissions=sorted(wanted),
            expires_at=datetime.now(UTC) + timedelta(days=expires_in_days),
            passcode_hash=security.hash_password(passcode) if passcode else None,
            recipient_name=recipient_name,
            recipient_email=email,
            reviewer_id=reviewer_id,
            created_by=ctx.user_id,
        ),
    )
    security_event("share_link_created", org_id=ctx.org_id, user_id=ctx.user_id, link_id=link.id)
    queued = False
    if email:
        what = "review" if kind == "review" else "delivery"
        url = app_link(settings, "share", token)
        extra = "\nYou will also need the passcode the sender gives you.\n" if passcode else ""
        queued = await queue_email(
            session,
            settings,
            email,
            f"{ctx.org.name} shared a {what} with you: {target.title}"[:200],
            f"Open it here (expires in {expires_in_days} days):\n\n{url}\n{extra}",
        )
    await record_activity(
        session,
        org_id=ctx.org_id,
        actor_id=ctx.user_id,
        verb="share_link.created",
        object_type=kind,
        object_id=target.id,
        workspace_id=target.workspace_id,
        meta={"permissions": link.permissions},
    )
    return link, token, queued and settings.email_configured


def link_fields(link: ShareLink) -> dict[str, Any]:
    fields = {c.name: getattr(link, c.name) for c in ShareLink.__table__.columns}
    fields["has_passcode"] = link.passcode_hash is not None
    return fields


async def _target(
    session: AsyncSession, ctx: OrgContext, kind: str, target_id: uuid.UUID, level: str
) -> Review | Delivery:
    access.require_staff(ctx)
    model = Review if kind == "review" else Delivery
    return await access.authorize_row(
        session, ctx, model, target_id, level, what=f"{kind.title()} not found"
    )


async def create_link(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    kind: str,
    target_id: uuid.UUID,
    **options: Any,
) -> tuple[ShareLink, str, bool]:
    ctx = await access.authorize_org(session, user_id, org_id)
    target = await _target(session, ctx, kind, target_id, "edit")
    if isinstance(target, Delivery) and target.status != "sent":
        raise AppError(409, "not_sent", "Send the delivery before sharing it")
    return await issue(session, settings, ctx, target, **options)


async def list_links(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, kind: str, target_id: uuid.UUID
) -> list[ShareLink]:
    ctx = await access.authorize_org(session, user_id, org_id)
    await _target(session, ctx, kind, target_id, "view")
    return await review_repo.links_for(session, org_id, **{f"{kind}_id": target_id})


async def revoke_link(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, link_id: uuid.UUID
) -> None:
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    link = await access.authorize_row(
        session, ctx, ShareLink, link_id, "edit", what="Link not found"
    )
    if link.revoked_at is None:
        await repo.update(session, link, {"revoked_at": datetime.now(UTC)})
        await security_events.record(
            session, org_id, user_id, "share_link.revoked", "share_link", link.id
        )


async def list_open(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, maker: uuid.UUID | None
) -> list[dict[str, Any]]:
    """For whoever manages the organisation: they see and edit every workspace of it."""
    await access.authorize_org(session, user_id, org_id, "manager")
    rows = await review_repo.open_links(session, org_id, datetime.now(UTC), maker)
    return [
        link_fields(row.ShareLink)
        | {
            "target_id": row.ShareLink.review_id or row.ShareLink.delivery_id,
            "title": row.title,
            "workspace_name": row.workspace_name,
            "client_name": row.client_name,
            "maker": {
                "id": row.ShareLink.created_by,
                "name": row.maker_name,
                "status": row.maker_status,
            },
        }
        for row in rows
    ]


async def end_all_of(
    session: AsyncSession, org_id: uuid.UUID, actor_id: uuid.UUID, maker: uuid.UUID
) -> int:
    ended = await review_repo.end_links_of(session, org_id, datetime.now(UTC), maker)
    for link_id in ended:
        await security_events.record(
            session, org_id, actor_id, "share_link.revoked", "share_link", link_id
        )
    return len(ended)


async def count_open(session: AsyncSession, org_id: uuid.UUID, maker: uuid.UUID) -> int:
    return await review_repo.count_open_links(session, org_id, datetime.now(UTC), maker)


async def tell_managers(
    session: AsyncSession, org_id: uuid.UUID, maker: uuid.UUID, name: str, count: int
) -> None:
    """Clients go on working through these links, so they stay open. Somebody has to know."""
    title = f"{count} links made by {name} still open"
    if count == 1:
        title = f"1 link made by {name} still opens"
    await notify(
        session,
        user_ids=await org_repo.administrators(session, org_id),
        org_id=org_id,
        kind="member.links_open",
        title=title,
        body="Look at them under Team and end those that nobody needs.",
        object_type="user",
        object_id=maker,
        path=f"#/b/{org_id}/team",
    )

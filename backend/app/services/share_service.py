"""What someone holding a share link can see and do. Return the minimum: no member addresses,
no internal comments, nothing about the organisation beyond its name.

Identities here are self-declared and always presented as unverified.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import (
    Delivery,
    DeliveryEvent,
    ReviewComment,
    Reviewer,
    ReviewView,
    ShareLink,
)
from app.repositories import base as repo
from app.repositories import delivery as delivery_repo
from app.repositories import review as review_repo
from app.services import (
    access,
    client_view,
    delivery_service,
    entitlements,
    film_service,
    review_service,
    rounds,
)
from app.services.access import ShareContext
from app.services.activity_service import notify, record_activity
from app.storage import Storage


async def _delivery(
    session: AsyncSession, share: ShareContext, latest: bool
) -> tuple[Delivery, datetime | None]:
    """The linked delivery, or with `latest` its newest version, and when it was replaced.

    The way to the newest version is the old link itself, so it ends with that link.
    A version sent with `old_links` off is not mentioned at all."""
    newest = await delivery_service.newest_version(session, share.delivery, for_links=True)
    if newest is None:
        return share.delivery, None
    return (newest[0], None) if latest else (share.delivery, newest[1])


async def describe(
    session: AsyncSession, token: str, passcode: str | None, latest: bool = False
) -> dict[str, Any]:
    share = await access.authorize_share(session, token, passcode)
    link = share.link
    out: dict[str, Any] = {
        "kind": link.kind,
        "organisation_name": share.org.name,
        "permissions": link.permissions,
        "expires_at": link.expires_at,
        "recipient_name": link.recipient_name,
        # Whoever sent this answers for it, not whoever runs the server.
        "contact_email": share.org.profile.get("contact_email") or "",
        "privacy_url": share.org.profile.get("privacy_url") or "",
        # Plans without their own branding show "made with" on what they send out.
        "show_platform_badge": not (
            await entitlements.plan_for(session, share.org.id)
        ).share_branding,
    }
    if link.kind == "review":
        review = share.review
        project = await review_repo.project(session, review.project_id)
        out["review"] = {
            "title": review.title,
            "project_name": project.name if project else "",
            "round": review.round,
            "status": review.status,
            "due_date": review.due_date,
            "films": await film_service.of_review(session, review, seen_by=asked(link)),
        }
        return out
    delivery, replaced_at = await _delivery(session, share, latest)
    rows = await delivery_repo.items(session, delivery.id)
    renewed = await delivery_service.renewed_at(session, delivery, rows)
    out["delivery"] = {
        "replaced_at": replaced_at,
        "title": delivery.title,
        "message": delivery.message,
        "sent_at": delivery.sent_at,
        "archive_ready": delivery.archive_blob_id is not None,
        "items": [
            {
                "id": item.id,
                "path": item.path,
                "format": item.format,
                "width": item.width,
                "height": item.height,
                "bytes": blob.bytes,
                "sha256": blob.sha256,
                "approval_status": item.approval_status,
                "has_preview": item.preview_blob_id is not None,
                "renewed_at": renewed.get(item.id),
            }
            for item, blob in rows
        ],
    }
    return out


def asked(link: ShareLink) -> str:
    """Whose earlier rounds this link may show: nobody's when it was made without a name."""
    return (link.recipient_email or "-").lower()


async def _shown(
    session: AsyncSession, share: ShareContext, review_id: uuid.UUID | None
) -> ReviewView:
    """The view of this round, or of an earlier one this person was asked in."""
    if review_id is None:
        return await client_view.shown(session, share.review)
    for earlier in await rounds.earlier(session, share.review, seen_by=asked(share.link)):
        if earlier.id == review_id:
            return await client_view.shown(session, earlier)
    raise access.not_found("Round not found")


async def pages(
    session: AsyncSession, token: str, passcode: str | None, review_id: uuid.UUID | None = None
) -> list[dict[str, Any]]:
    share = await access.authorize_share(session, token, passcode)
    return (await _shown(session, share, review_id)).pages


async def page_file(
    session: AsyncSession,
    storage: Storage,
    token: str,
    passcode: str | None,
    name: str,
    review_id: uuid.UUID | None = None,
) -> tuple[bytes, str]:
    """Only what stands in the list of that view, by the name its pages use."""
    share = await access.authorize_share(session, token, passcode)
    view = await _shown(session, share, review_id)
    blob = await client_view.file(session, view, name)
    return await storage.get(blob.storage_key), blob.mime


def _shared_comment(comment: ReviewComment, link_id: uuid.UUID) -> dict[str, Any]:
    fields = review_service.comment_fields(comment)
    fields["mine"] = comment.link_id == link_id
    return fields


async def comments(session: AsyncSession, token: str, passcode: str | None) -> list[dict[str, Any]]:
    share = await access.authorize_share(session, token, passcode)
    rows = await review_service.visible_comments(session, share.review, internal=False)
    return [_shared_comment(c, share.link.id) for c in rows]


def _identity(share: ShareContext, name: str | None, email: str | None) -> tuple[str, str]:
    """A named link speaks for its recipient; otherwise the visitor introduces themselves."""
    link = share.link
    chosen_email = link.recipient_email or (email or "").lower()
    chosen_name = link.recipient_name or (name or "").strip()
    if not chosen_name:
        chosen_name = link.recipient_email
    if not chosen_name:
        raise AppError(422, "identity_required", "Tell us your name")
    return chosen_name[:200], chosen_email


async def add_comment(
    session: AsyncSession, token: str, passcode: str | None, data: dict[str, Any]
) -> dict[str, Any]:
    share = await access.authorize_share(session, token, passcode, "comment")
    review = share.review
    if review.status in ("superseded", "cancelled"):
        raise AppError(409, "review_closed", f"This review is {review.status}")
    name, email = _identity(share, data.pop("name"), data.pop("email"))
    if data["parent_id"] is not None:
        await review_service.comment_in(session, review, data["parent_id"], internal=False)
    await film_service.check_time(session, review, data)
    comment = await repo.add(
        session,
        ReviewComment(
            org_id=share.org.id,
            review_id=review.id,
            link_id=share.link.id,
            reviewer_id=share.link.reviewer_id,
            author_name=name,
            author_email=email,
            **data,
        ),
    )
    await record_activity(
        session,
        org_id=share.org.id,
        actor_id=None,
        verb="review.commented",
        object_type="review",
        object_id=review.id,
        workspace_id=review.workspace_id,
        meta={"external": True},
    )
    return _shared_comment(comment, share.link.id)


async def decide(
    session: AsyncSession,
    token: str,
    passcode: str | None,
    decision: str,
    note: str,
    name: str | None,
    email: str | None,
) -> tuple[str, str]:
    share = await access.authorize_share(session, token, passcode, "approve")
    review = await repo.get_in_org(
        session, type(share.review), share.org.id, share.review.id, for_update=True
    )
    review_service.require_open(review)
    reviewers = await review_repo.reviewers(session, review.id)
    if share.link.reviewer_id is not None:
        reviewer = next((r for r in reviewers if r.id == share.link.reviewer_id), None)
    else:
        # An unnamed link: visitors can only ever speak as people introduced through it, so
        # typing a listed reviewer's address cannot overwrite their decision.
        shown_name, shown_email = _identity(share, name, email)
        if not shown_email:
            raise AppError(422, "identity_required", "Tell us your name and email")
        reviewer = next(
            (r for r in reviewers if r.via_link_id == share.link.id and r.email == shown_email),
            None,
        )
        if reviewer is None:
            if sum(r.via_link_id == share.link.id for r in reviewers) >= 20:
                raise AppError(429, "too_many_reviewers", "This link has been used too widely")
            reviewer = await repo.add(
                session,
                Reviewer(
                    org_id=share.org.id,
                    review_id=review.id,
                    email=shown_email,
                    name=shown_name,
                    via_link_id=share.link.id,
                ),
            )
    if reviewer is None:
        raise access.not_found("Link not found")
    await review_service.record_decision(session, review, reviewer, decision, note, None)
    return decision, review.status


# Delivery


async def _record(
    session: AsyncSession, share: ShareContext, delivery: Delivery, kind: str,
    item_id: uuid.UUID | None = None, name: str = "", email: str = "",
) -> DeliveryEvent:  # fmt: skip
    return await repo.add(
        session,
        DeliveryEvent(
            org_id=share.org.id,
            delivery_id=delivery.id,
            kind=kind,
            link_id=share.link.id,
            item_id=item_id,
            actor_name=name or share.link.recipient_name,
            actor_email=email or share.link.recipient_email,
        ),
    )


async def _downloaded(
    session: AsyncSession, share: ShareContext, delivery: Delivery, item_id: uuid.UUID | None
) -> None:
    first = not await delivery_repo.link_event(session, delivery.id, share.link.id, "downloaded")
    await _record(session, share, delivery, "downloaded", item_id)
    if first:
        who = share.link.recipient_name or share.link.recipient_email or "Someone with the link"
        await notify(
            session,
            user_ids=[delivery.sent_by] if delivery.sent_by else [],
            org_id=share.org.id,
            kind="delivery.downloaded",
            title=f"{who} downloaded {delivery.title}",
            object_type="delivery",
            object_id=delivery.id,
        )
        await record_activity(
            session,
            org_id=share.org.id,
            actor_id=None,
            verb="delivery.downloaded",
            object_type="delivery",
            object_id=delivery.id,
            workspace_id=delivery.workspace_id,
            meta={"external": True},
        )


async def download_item(
    session: AsyncSession,
    token: str,
    passcode: str | None,
    item_id: uuid.UUID,
    latest: bool = False,
) -> tuple[Any, str]:
    share = await access.authorize_share(session, token, passcode, "download")
    delivery, _ = await _delivery(session, share, latest)
    file = await delivery_service.item_file(session, delivery, item_id)
    await _downloaded(session, share, delivery, item_id)
    return file


async def item_preview(
    session: AsyncSession,
    storage: Storage,
    token: str,
    passcode: str | None,
    item_id: uuid.UUID,
    latest: bool = False,
) -> bytes:
    """Smaller than the file, so it is also shown where downloading is not allowed."""
    share = await access.authorize_share(session, token, passcode)
    delivery, _ = await _delivery(session, share, latest)
    return await delivery_service.preview_file(session, storage, delivery, item_id)


async def download_archive(
    session: AsyncSession, token: str, passcode: str | None, latest: bool = False
) -> tuple[str, str]:
    share = await access.authorize_share(session, token, passcode, "download")
    delivery, _ = await _delivery(session, share, latest)
    found = await delivery_service.archive_of(session, delivery)
    await _downloaded(session, share, delivery, None)
    return found


async def receipt(
    session: AsyncSession,
    token: str,
    passcode: str | None,
    name: str | None,
    email: str | None,
    latest: bool = False,
) -> DeliveryEvent:
    """The recipient confirms they have the files. Once per link."""
    share = await access.authorize_share(session, token, passcode)
    # Lock the delivery so two confirmations cannot both be recorded.
    shown, _ = await _delivery(session, share, latest)
    delivery = await repo.get_in_org(session, Delivery, share.org.id, shown.id, for_update=True)
    existing = await delivery_repo.link_event(session, delivery.id, share.link.id, "received")
    if existing is not None:
        return existing
    shown_name, shown_email = _identity(share, name, email)
    event = await _record(session, share, delivery, "received", None, shown_name, shown_email)
    await record_activity(
        session,
        org_id=share.org.id,
        actor_id=None,
        verb="delivery.received",
        object_type="delivery",
        object_id=delivery.id,
        workspace_id=delivery.workspace_id,
        meta={"external": True},
    )
    return event

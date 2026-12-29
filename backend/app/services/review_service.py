"""Reviews pin an immutable snapshot (ADR-0016 item 8). The outcome is decided in one place,
`_evaluate`, under a lock on the review row."""

import uuid
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.hashing import content_hash
from app.models import (
    Job,
    Review,
    ReviewAsset,
    ReviewComment,
    ReviewDecision,
    Reviewer,
    User,
)
from app.repositories import assets as asset_repo
from app.repositories import base as repo
from app.repositories import orgs as org_repo
from app.repositories import review as review_repo
from app.repositories import snapshots as snapshot_repo
from app.services import (
    access,
    asset_service,
    client_view,
    film_service,
    job_service,
    link_service,
    live,
    members,
)
from app.services.access import OrgContext
from app.services.activity_service import notify, record_activity
from app.services.pagination import decode_cursor, page


async def _log(
    session: AsyncSession,
    review: Review,
    actor_id: uuid.UUID | None,
    verb: str,
    staff_only: bool = False,
    **meta: Any,
) -> None:
    await record_activity(
        session,
        org_id=review.org_id,
        actor_id=actor_id,
        verb=verb,
        object_type="review",
        object_id=review.id,
        workspace_id=review.workspace_id,
        meta={"title": review.title, "round": review.round, **meta},
        staff_only=staff_only,
    )


async def _comment_changed(session: AsyncSession, comment: ReviewComment) -> None:
    """Edits, removals and resolutions are not news for the feed, only for open screens."""
    review = await repo.get_in_org(session, Review, comment.org_id, comment.review_id)
    await live.publish(
        session,
        "activity",
        org_id=comment.org_id,
        workspace_id=review.workspace_id,
        object_type="review",
        object_id=review.id,
        staff_only=comment.internal,
    )


async def review_for(
    session: AsyncSession,
    ctx: OrgContext,
    review_id: uuid.UUID,
    level: str = "view",
    *,
    for_update: bool = False,
) -> Review:
    return await access.authorize_row(
        session, ctx, Review, review_id, level, what="Review not found", for_update=for_update
    )


async def _context(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> OrgContext:
    return await access.authorize_org(session, user_id, org_id)


async def _open_review(
    session: AsyncSession,
    ctx: OrgContext,
    project_id: uuid.UUID,
    **values: Any,
) -> Review:
    """Snapshot the project as it is now and freeze the files it refers to."""
    project, project_ctx = await access.authorize_project(session, ctx.user_id, project_id, "edit")
    if project_ctx is None or project.org_id != ctx.org_id:
        raise access.not_found("Project not found")
    snap = await snapshot_repo.create(
        session,
        project_id=project.id,
        revision=project.revision,
        label=f"Review: {values['title']}"[:200],
        reason="manual",
        document=project.document,
        created_by=ctx.user_id,
    )
    review = await repo.add(
        session,
        Review(
            org_id=ctx.org_id,
            workspace_id=project.workspace_id,
            project_id=project.id,
            snapshot_id=snap.id,
            content_hash=content_hash(project.document),
            created_by=ctx.user_id,
            **values,
        ),
    )
    shas = asset_service.document_shas(project.document)
    for _, blob in await asset_repo.project_links(session, project.id):
        if blob.sha256 in shas:
            session.add(ReviewAsset(org_id=ctx.org_id, review_id=review.id, blob_id=blob.id))
    await session.flush()
    return review


async def _ask_members(session: AsyncSession, ctx: OrgContext, review: Review) -> None:
    await notify(
        session,
        user_ids=[
            r.user_id
            for r in await review_repo.reviewers(session, review.id)
            if r.user_id and r.user_id != ctx.user_id
        ],
        org_id=ctx.org_id,
        kind="review.requested",
        title=f"Your review is requested: {review.title}",
        object_type="review",
        object_id=review.id,
    )


async def _invite_external(
    session: AsyncSession,
    settings: Settings,
    ctx: OrgContext,
    review: Review,
    reviewers: list[Reviewer],
    days: int,
) -> list[dict[str, Any]]:
    links = []
    for reviewer in reviewers:
        link, token, queued = await link_service.issue(
            session,
            settings,
            ctx,
            review,
            permissions=["view", "comment", "approve"],
            expires_in_days=days,
            recipient_name=reviewer.name,
            recipient_email=reviewer.email,
            reviewer_id=reviewer.id,
        )
        links.append(
            {
                "link_id": link.id,
                "recipient_email": reviewer.email,
                "token": token,
                "email_queued": queued,
            }
        )
    return links


async def create_review(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    data: dict[str, Any],
) -> tuple[Review, list[dict[str, Any]]]:
    ctx = await _context(session, user_id, org_id)
    access.require_staff(ctx)
    job_id = data["job_id"]
    project_id = data["project_id"]
    if job_id is not None:
        job: Job = await job_service.job_for(session, ctx, job_id, "edit")
        project = await review_repo.project(session, project_id)
        if project is None or project.workspace_id != job.workspace_id:
            raise access.not_found("Project not found")
    review = await _open_review(
        session,
        ctx,
        project_id,
        job_id=job_id,
        title=data["title"],
        policy=data["policy"],
        due_date=data["due_date"],
    )
    wanted = set(data["member_ids"])
    visible = await members.who_can_see(session, ctx, review.workspace_id, wanted, guests=True)
    if wanted - visible:
        raise access.not_found("Member not found")
    await film_service.take_in(session, ctx, review, data["film_ids"])
    await client_view.take_in(session, ctx, review, data["view_id"])
    names = {m.user_id: m.display_name for m in await org_repo.list_members(session, org_id)}
    for member_id in dict.fromkeys(data["member_ids"]):
        session.add(
            Reviewer(org_id=org_id, review_id=review.id, user_id=member_id, name=names[member_id])
        )
    external = []
    for person in {p["email"].lower(): p for p in data["external"]}.values():
        external.append(
            await repo.add(
                session,
                Reviewer(
                    org_id=org_id,
                    review_id=review.id,
                    email=person["email"].lower(),
                    name=person["name"],
                ),
            )
        )
    await session.flush()
    links = await _invite_external(
        session, settings, ctx, review, external, data["link_expires_in_days"]
    )
    await _ask_members(session, ctx, review)
    await job_service.apply_event(session, org_id, job_id, "review_opened", user_id)
    await _log(session, review, user_id, "review.opened")
    return review, links


async def new_round(
    session: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    due_date: date | None,
    days: int,
    film_ids: list[uuid.UUID],
    view_id: uuid.UUID | None,
) -> tuple[Review, list[dict[str, Any]]]:
    ctx = await _context(session, user_id, org_id)
    access.require_staff(ctx)
    previous = await review_for(session, ctx, review_id, "edit", for_update=True)
    if previous.status in ("superseded", "cancelled"):
        raise AppError(409, "review_closed", f"This review is {previous.status}")
    review = await _open_review(
        session,
        ctx,
        previous.project_id,
        job_id=previous.job_id,
        title=previous.title,
        policy=previous.policy,
        due_date=due_date,
        round=previous.round + 1,
        previous_id=previous.id,
    )
    await film_service.take_in(session, ctx, review, film_ids)
    await client_view.take_in(session, ctx, review, view_id)
    previous.status = "superseded"
    external = []
    for old in await review_repo.reviewers(session, previous.id):
        if old.via_link_id is not None:
            continue
        if old.user_id and not await members.who_can_see(
            session, ctx, review.workspace_id, [old.user_id], guests=True
        ):
            continue
        copy = await repo.add(
            session,
            Reviewer(
                org_id=org_id,
                review_id=review.id,
                user_id=old.user_id,
                email=old.email,
                name=old.name,
            ),
        )
        if copy.user_id is None:
            external.append(copy)
    links = await _invite_external(session, settings, ctx, review, external, days)
    await _ask_members(session, ctx, review)
    await job_service.apply_event(session, org_id, review.job_id, "review_opened", user_id)
    await _log(session, review, user_id, "review.new_round")
    return review, links


async def cancel_review(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, review_id: uuid.UUID
) -> Review:
    ctx = await _context(session, user_id, org_id)
    access.require_staff(ctx)
    review = await review_for(session, ctx, review_id, "edit", for_update=True)
    if review.status != "open":
        raise AppError(409, "review_closed", f"This review is {review.status}")
    await repo.update(session, review, {"status": "cancelled"})
    await _log(session, review, user_id, "review.cancelled")
    return review


async def list_reviews(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    project_id: uuid.UUID | None,
    job_id: uuid.UUID | None,
    status: str | None,
    limit: int,
    cursor: str | None,
) -> tuple[list[Review], str | None]:
    after = decode_cursor(cursor)
    ctx = await _context(session, user_id, org_id)
    ids = list(await access.workspace_levels(session, ctx))
    rows = await review_repo.list_reviews(
        session, org_id, ids, project_id, job_id, status, limit + 1, after
    )
    return page(rows, limit)


def _fields(review: Review) -> dict[str, Any]:
    return {c.name: getattr(review, c.name) for c in Review.__table__.columns}


async def get_review(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, review_id: uuid.UUID
) -> dict[str, Any]:
    ctx = await _context(session, user_id, org_id)
    review = await review_for(session, ctx, review_id)
    reviewers = await review_repo.reviewers(session, review.id)
    history = await review_repo.decisions(session, review.id)
    current = {d.reviewer_id: d.decision for d in history if d.superseded_at is None}
    emails = {m.user_id: m.email for m in await org_repo.list_members(session, org_id)}
    return {
        **_fields(review),
        "reviewers": [
            {
                "id": r.id,
                "user_id": r.user_id,
                "name": r.name,
                # Guests do not get other people's addresses.
                "email": "" if ctx.is_guest else (r.email or emails.get(r.user_id, "")),
                "verified": r.user_id is not None,
                "decision": current.get(r.id),
            }
            for r in reviewers
        ],
        "history": history,
        "films": await film_service.of_review(session, review),
        "shown_pages": await client_view.page_ids(session, review),
    }


async def get_snapshot_document(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, review_id: uuid.UUID
) -> dict[str, Any]:
    ctx = await _context(session, user_id, org_id)
    review = await review_for(session, ctx, review_id)
    return (await review_repo.snapshot(session, review.snapshot_id)).document


# Decisions


async def _evaluate(session: AsyncSession, review: Review) -> str:
    """The only place a review outcome is computed. `review` is locked by the caller.

    Any current "changes requested" closes it. Otherwise `any` needs one approval and `all`
    needs every listed reviewer.
    """
    current = {
        d.reviewer_id: d.decision
        for d in await review_repo.decisions(session, review.id)
        if d.superseded_at is None
    }
    if "changes_requested" in current.values():
        return "changes_requested"
    reviewers = await review_repo.reviewers(session, review.id)
    approved = [current.get(r.id) == "approved" for r in reviewers]
    if approved and (all(approved) if review.policy == "all" else any(approved)):
        return "approved"
    return "open"


async def record_decision(
    session: AsyncSession,
    review: Review,
    reviewer: Reviewer,
    decision: str,
    note: str,
    actor_id: uuid.UUID | None,
) -> None:
    """Shared by members and share links. `review` must be locked and still open."""
    now = datetime.now(UTC)
    await review_repo.retire_decision(session, reviewer.id, now)
    session.add(
        ReviewDecision(
            org_id=review.org_id,
            review_id=review.id,
            reviewer_id=reviewer.id,
            decision=decision,
            note=note,
        )
    )
    await session.flush()
    await _log(session, review, actor_id, "review.decision", decision=decision)
    outcome = await _evaluate(session, review)
    if outcome == "open":
        return
    review.status, review.decided_at = outcome, now
    await session.flush()
    event = "review_approved" if outcome == "approved" else "review_changes_requested"
    await job_service.apply_event(session, review.org_id, review.job_id, event, actor_id)
    words = "approved" if outcome == "approved" else "changes requested"
    await notify(
        session,
        user_ids={review.created_by} - {actor_id},
        org_id=review.org_id,
        kind="review.decided",
        title=f"{review.title}: {words}",
        object_type="review",
        object_id=review.id,
    )
    await _log(session, review, actor_id, f"review.{outcome}")


def require_open(review: Review) -> None:
    if review.status != "open":
        raise AppError(
            409, "review_closed", f"This review is {review.status}", {"status": review.status}
        )


async def decide(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    decision: str,
    note: str,
) -> dict[str, Any]:
    ctx = await _context(session, user_id, org_id)
    review = await review_for(session, ctx, review_id, "view", for_update=True)
    reviewer = next(
        (r for r in await review_repo.reviewers(session, review.id) if r.user_id == user_id),
        None,
    )
    if reviewer is None:
        raise access.forbidden("You are not a reviewer of this")
    require_open(review)
    await record_decision(session, review, reviewer, decision, note, user_id)
    return await get_review(session, user_id, org_id, review_id)


# Comments


def comment_fields(comment: ReviewComment) -> dict[str, Any]:
    fields = {c.name: getattr(comment, c.name) for c in ReviewComment.__table__.columns}
    fields["verified"] = comment.author_id is not None
    fields["resolved"] = comment.resolved_at is not None
    fields["deleted"] = comment.deleted_at is not None
    return fields


async def visible_comments(
    session: AsyncSession, review: Review, *, internal: bool
) -> list[ReviewComment]:
    where = [ReviewComment.review_id == review.id]
    if not internal:
        where += [ReviewComment.internal.is_(False), ReviewComment.deleted_at.is_(None)]
    return await repo.list_in_org(session, ReviewComment, review.org_id, *where)


async def comment_in(
    session: AsyncSession, review: Review, comment_id: uuid.UUID, *, internal: bool
) -> ReviewComment:
    comment = await repo.get_in_org(session, ReviewComment, review.org_id, comment_id)
    if comment is None or comment.review_id != review.id or (comment.internal and not internal):
        raise access.not_found("Comment not found")
    return comment


async def _with_changes(session: AsyncSession, rows: list[ReviewComment]) -> list[dict[str, Any]]:
    """With what was changed for them, where that was written down."""
    found = await review_repo.comment_changes(session, [c.id for c in rows if c.resolved_at])
    out = []
    for comment in rows:
        fields = comment_fields(comment)
        if (change := found.get(comment.id)) is not None:
            keys = ("objects", "total", "created_at")
            fields["changed"] = {k: getattr(change, k) for k in keys}
        out.append(fields)
    return out


async def list_comments(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, review_id: uuid.UUID
) -> list[dict[str, Any]]:
    ctx = await _context(session, user_id, org_id)
    review = await review_for(session, ctx, review_id)
    rows = await visible_comments(session, review, internal=not ctx.is_guest)
    out = await _with_changes(session, rows)
    if ctx.is_guest:  # guests do not get other people's addresses
        for fields in out:
            fields["author_email"] = ""
    return out


async def add_comment(
    session: AsyncSession,
    user: User,
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    data: dict[str, Any],
) -> dict[str, Any]:
    ctx = await _context(session, user.id, org_id)
    review = await review_for(session, ctx, review_id, "comment")
    if ctx.is_guest:
        data["internal"] = False
    if data["parent_id"] is not None:
        parent = await comment_in(session, review, data["parent_id"], internal=not ctx.is_guest)
        data["internal"] = data["internal"] or parent.internal
    await film_service.check_time(session, review, data)
    comment = await repo.add(
        session,
        ReviewComment(
            org_id=org_id,
            review_id=review.id,
            author_id=user.id,
            author_name=user.display_name or "Member",
            **data,
        ),
    )
    await _log(session, review, user.id, "review.commented", staff_only=comment.internal)
    return comment_fields(comment)


async def _member_comment(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    comment_id: uuid.UUID,
) -> tuple[OrgContext, ReviewComment]:
    ctx = await _context(session, user_id, org_id)
    review = await review_for(session, ctx, review_id, "comment")
    return ctx, await comment_in(session, review, comment_id, internal=not ctx.is_guest)


async def edit_comment(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: str,
) -> dict[str, Any]:
    _, comment = await _member_comment(session, user_id, org_id, review_id, comment_id)
    if comment.author_id != user_id or comment.deleted_at:
        raise access.forbidden("You can only edit your own comments")
    await repo.update(session, comment, {"body": body, "edited_at": datetime.now(UTC)})
    await _comment_changed(session, comment)
    return comment_fields(comment)


async def delete_comment(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    comment_id: uuid.UUID,
) -> None:
    _, comment = await _member_comment(session, user_id, org_id, review_id, comment_id)
    if comment.author_id != user_id:
        raise access.forbidden("You can only delete your own comments")
    # The row stays so that replies keep their place.
    await repo.update(session, comment, {"body": "", "deleted_at": datetime.now(UTC)})
    await _comment_changed(session, comment)


async def resolve_comment(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    comment_id: uuid.UUID,
    resolved: bool,
) -> dict[str, Any]:
    ctx, comment = await _member_comment(session, user_id, org_id, review_id, comment_id)
    if resolved and comment.resolved_at is None:
        from app.services import review_changes  # it needs this module itself

        review = await review_for(session, ctx, review_id, "comment")
        await review_changes.record(session, review, comment, user_id)
        # Comparing took a while without a transaction: is all of that still so?
        _, comment = await _member_comment(session, user_id, org_id, review_id, comment_id)
    elif not resolved:
        await review_repo.drop_comment_change(session, comment.id)
    await repo.update(
        session,
        comment,
        {
            "resolved_at": datetime.now(UTC) if resolved else None,
            "resolved_by": user_id if resolved else None,
        },
    )
    await _comment_changed(session, comment)
    return (await _with_changes(session, [comment]))[0]

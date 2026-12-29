"""The client's own copy of a design under review (ADR-0043).

A link never leads to the project. The Studio draws the pages that are to be reviewed, the server
checks them and keeps them with a fixed list of files, and a link can fetch those and nothing else.
"""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.hashing import content_hash
from app.models import Review, ReviewView, ReviewViewFile
from app.repositories import base as repo
from app.repositories import review as review_repo
from app.services import access, asset_service, media, view_files
from app.services.access import OrgContext
from app.services.activity_service import notify
from app.storage import Storage

UNUSED = timedelta(days=2)
MISSING = "review.view_missing"


def _output_pages(document: dict[str, Any]) -> set[str]:
    pages = document.get("pages") or {}
    return {
        i for i in document.get("pageOrder") or [] if (pages.get(i) or {}).get("role") != "parent"
    }


async def add(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    archive: Path,
    *,
    project_id: uuid.UUID | None,
    revision: int | None,
    review_id: uuid.UUID | None,
) -> ReviewView:
    """For a review about to be opened (project and revision), or for one that has none yet."""
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    if review_id is not None:
        review = await access.authorize_row(
            session, ctx, Review, review_id, "edit", what="Review not found", for_update=True
        )
        if await review_repo.view_of(session, review.id) is not None:
            raise AppError(409, "client_view_exists", "This review has its client's view already")
        project_id = review.project_id
        document = (await review_repo.snapshot(session, review.snapshot_id)).document
        print_ = review.content_hash
    elif project_id is not None:
        project, project_ctx = await access.authorize_project(session, user_id, project_id, "edit")
        if project_ctx is None or project.org_id != org_id:
            raise access.not_found("Project not found")
        if project.revision != revision:
            raise AppError(409, "project_changed", "The project was changed meanwhile")
        document, print_ = project.document, content_hash(project.document)
    else:
        raise AppError(422, "invalid_upload", "Name a project or a review")
    view = await asyncio.to_thread(view_files.read, archive)
    if not {p["id"] for p in view.pages} <= _output_pages(document):
        raise access.not_found("Page not found in this project")
    row = await repo.add(
        session,
        ReviewView(
            org_id=org_id,
            review_id=review_id,
            project_id=project_id,
            content_hash=print_,
            pages=view.pages,
            nodes=view.nodes,
            added_by=user_id,
        ),
    )
    for name, data in view.files.items():
        file = await asyncio.to_thread(media.process, data)  # pictures lose their notes here
        blob = await asset_service.store_blob(session, storage, file, org_id=org_id, user_id=None)
        session.add(ReviewViewFile(org_id=org_id, view_id=row.id, name=name, blob_id=blob.id))
    await session.flush()
    return row


async def take_in(
    session: AsyncSession, ctx: OrgContext, review: Review, view_id: uuid.UUID | None
) -> None:
    """Only one the same person added, drawn from exactly what this round froze."""
    if view_id is None:
        return
    view = await repo.get_in_org(session, ReviewView, ctx.org_id, view_id)
    if (
        view is None
        or view.review_id is not None
        or view.added_by != ctx.user_id
        or view.project_id != review.project_id
    ):
        raise access.not_found("Client's view not found")
    if view.content_hash != review.content_hash:
        raise AppError(409, "project_changed", "The project was changed meanwhile")
    view.review_id = review.id
    await session.flush()


async def shown(session: AsyncSession, review: Review) -> ReviewView:
    """What a link of this review shows. Reviews from before 0.5.0 have none until somebody of the
    team opens Rune, which draws it; until then the client is told so, and so is the team."""
    view = await review_repo.view_of(session, review.id)
    if view is not None:
        return view
    if not await review_repo.told(session, review.org_id, MISSING, review.id):
        await notify(
            session,
            user_ids=[review.created_by],
            org_id=review.org_id,
            kind=MISSING,
            title=f"A client can't open {review.title} yet",
            body="Rune sends clients less than before: only what they are to see. Open Reviews in"
            " your organisation and choose Prepare now. The link stays the same and nothing is"
            " lost.",
            object_type="review",
            object_id=review.id,
        )
        await session.commit()  # the refusal below must not take it back
    raise AppError(
        409,
        "client_view_missing",
        "This design is being prepared for you again. The sender has been told. Your link,"
        " comments and approvals are kept.",
    )


async def file(session: AsyncSession, view: ReviewView, name: str) -> Any:
    blob = await review_repo.view_file(session, view.id, name)
    if blob is None:
        raise access.not_found("File not found")
    return blob


async def page_ids(session: AsyncSession, review: Review) -> list[str] | None:
    view = await review_repo.view_of(session, review.id)
    return None if view is None else [p["id"] for p in view.pages]


async def waiting(session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> list[Review]:
    """Reviews a client can still open that have no view, newest first: the Studio draws them."""
    ctx = await access.authorize_org(session, user_id, org_id)
    if ctx.is_guest:
        return []
    levels = await access.workspace_levels(session, ctx)
    editable = [
        w for w, level in levels.items() if access.LEVEL_RANK[level] >= access.LEVEL_RANK["edit"]
    ]
    return await review_repo.without_view(session, org_id, editable, datetime.now(UTC))


async def purge(session: AsyncSession, now: datetime | None = None) -> None:
    await review_repo.drop_unused_views(session, (now or datetime.now(UTC)) - UNUSED)

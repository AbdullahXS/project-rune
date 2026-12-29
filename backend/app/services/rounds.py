"""The rounds before a review, newest first."""

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Review
from app.repositories import base as repo
from app.repositories import review as review_repo

MAX_ROUNDS = 50


async def earlier(
    session: AsyncSession, review: Review, *, seen_by: str | None = None
) -> list[Review]:
    """`seen_by`: somebody from outside gets only the rounds this address was asked in."""
    out: list[Review] = []
    current, seen = review, {review.id}
    while current.previous_id and current.previous_id not in seen and len(seen) <= MAX_ROUNDS:
        found = await repo.get_in_org(session, Review, review.org_id, current.previous_id)
        if (
            found is None
            or found.project_id != review.project_id
            or found.workspace_id != review.workspace_id
        ):
            break
        seen.add(found.id)
        current = found
        if seen_by is not None and seen_by not in {
            r.email.lower() for r in await review_repo.reviewers(session, found.id) if r.email
        }:
            continue
        out.append(found)
    return out

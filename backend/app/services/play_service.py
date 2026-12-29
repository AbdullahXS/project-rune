"""Play tickets. A player in a page asks for a film by address alone: it can send neither the
passcode of a link nor our sign-in. So the page, which can, asks for a ticket first: a random value
good for one film in one round, for reading, for a short time. Only its hash is stored.

Every part of the film that is asked for is checked again, so a ticket ends with the link, the
membership or the review it was given for, also while the film is playing.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.models import Blob, PlayTicket, Review, ShareLink
from app.repositories import base as repo
from app.repositories import play as play_repo
from app.services import access, film_service, review_service, share_service

GOOD_FOR = timedelta(minutes=15)
# Browsers ask for "everything from here". They get this much and ask again, so that nothing keeps
# flowing long after a link was withdrawn.
PART_BYTES = 4 * 1024 * 1024


async def _give(
    session: AsyncSession,
    review: Review,
    film_id: uuid.UUID,
    current: str | None,
    *,
    link: ShareLink | None = None,
    user_id: uuid.UUID | None = None,
) -> tuple[str, int]:
    """(ticket, seconds it is good for). The one in use goes on if it is for the same film, round
    and person, so that the player keeps its address."""
    now = datetime.now(UTC)
    until, seconds = now + GOOD_FOR, int(GOOD_FOR.total_seconds())
    link_id = link.id if link else None
    if current:
        old = await play_repo.by_hash(session, security.hash_token(current), now)
        if old is not None and (old.film_id, old.review_id, old.link_id, old.user_id) == (
            film_id,
            review.id,
            link_id,
            user_id,
        ):
            old.expires_at = until
            return current, seconds
    ticket = security.new_url_token()
    await repo.add(
        session,
        PlayTicket(
            org_id=review.org_id,
            token_hash=security.hash_token(ticket),
            film_id=film_id,
            review_id=review.id,
            link_id=link_id,
            user_id=user_id,
            expires_at=until,
        ),
    )
    return ticket, seconds


async def for_client(
    session: AsyncSession, token: str, passcode: str | None, film_id: uuid.UUID, current: str | None
) -> tuple[str, int]:
    share = await access.authorize_share(session, token, passcode)
    seen_by = share_service.asked(share.link)
    await film_service.file_of(session, share.review, film_id, seen_by=seen_by)
    return await _give(session, share.review, film_id, current, link=share.link)


async def for_member(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    film_id: uuid.UUID,
    current: str | None,
) -> tuple[str, int]:
    ctx = await access.authorize_org(session, user_id, org_id)
    review = await review_service.review_for(session, ctx, review_id)
    await film_service.file_of(session, review, film_id)
    return await _give(session, review, film_id, current, user_id=user_id)


async def play(session: AsyncSession, ticket: str) -> tuple[Blob, str]:
    """Unknown, expired and withdrawn all answer the same 404."""
    missing = access.not_found("Film not found")
    found = await play_repo.by_hash(session, security.hash_token(ticket), datetime.now(UTC))
    if found is None:
        raise missing
    review_id, film_id, org_id = found.review_id, found.film_id, found.org_id
    if found.link_id is not None:
        link = await session.get(ShareLink, found.link_id)
        if link is None:
            raise missing
        org, target = await access.open_link(session, link)
        if not isinstance(target, Review) or target.id != review_id:
            raise missing
        await access.set_tenant(session, org.id)
        return await film_service.file_of(
            session, target, film_id, seen_by=share_service.asked(link)
        )
    if found.user_id is None:
        raise missing
    ctx = await access.authorize_org(session, found.user_id, org_id)
    review = await review_service.review_for(session, ctx, review_id)
    return await film_service.file_of(session, review, film_id)

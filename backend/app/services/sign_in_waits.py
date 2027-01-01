"""Guessing one account's password gets slow, however many addresses take part (ADR-0055).

Two counts, beside the limit for each address:
- one account from one network: five tries, then a wait that doubles from 30 seconds to 5 minutes;
- one account from all networks where it was never opened: thirty tries, then a wait that doubles
  from one second to one minute.

There is no lock. A wait ends by itself, asking meanwhile does not make it longer, and where the
owner has signed in before, tries from elsewhere count for nothing. An address without an account is
counted and answered the same way.
"""

import hashlib
import hmac
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.crypto import encrypt
from app.core.errors import AppError
from app.models import User
from app.repositories import sign_in_waits as waits_repo
from app.services import account_jobs, queue, security_events

HERE = {"free": 5, "first": 30, "most": 300, "forget": timedelta(days=1)}
ELSEWHERE = {"free": 30, "first": 1, "most": 60, "forget": timedelta(days=1)}
# The owner is told once a week at most, so that nobody can fill their mailbox with it.
MAIL_EVERY = timedelta(days=7)


@dataclass(frozen=True)
class Attempt:
    email: str
    here: str
    everywhere: str
    known: bool  # signed in from this network before


def _key(settings: Settings, *parts: str) -> str:
    text = "\n".join(("sign-in", *parts))
    return hmac.new(settings.jwt_secret.encode(), text.encode(), hashlib.sha256).hexdigest()


async def begin(session: AsyncSession, settings: Settings, email: str) -> Attempt | None:
    """Call it before the password is looked at. Raises while there is a wait."""
    if not settings.rate_limit_enabled:
        return None
    email, network = email.lower(), session.info.get("network", "")
    known = await waits_repo.been_here(session, email, network)
    attempt = Attempt(email, _key(settings, email, network), _key(settings, email), known)
    _, wait = await waits_repo.take(session, attempt.here, **HERE)
    if not wait and not known:
        count, wait = await waits_repo.take(session, attempt.everywhere, **ELSEWHERE)
        if count >= ELSEWHERE["free"]:
            await _tell_the_owner(session, settings, attempt)
    if wait:
        await session.rollback()  # the first count, if the second one refuses
        raise AppError(
            429,
            "rate_limited",
            "Too many tries. Wait, then try again",
            {"retry_after": wait},
            headers={"Retry-After": str(wait)},
        )
    await session.commit()  # counted, whatever becomes of this request
    return attempt


async def _tell_the_owner(session: AsyncSession, settings: Settings, attempt: Attempt) -> None:
    """Queued whether or not there is such an account; the worker finds out."""
    if settings.can_send_email and await waits_repo.may_mail(
        session, attempt.everywhere, MAIL_EVERY
    ):
        await queue.enqueue(
            session,
            account_jobs.GUESSED_AT,
            {"email": encrypt(settings, "mail", attempt.email)},
        )


async def failed(session: AsyncSession, attempt: Attempt | None) -> None:
    """For an address without an account: as much work as noting a failure on an account."""
    if attempt is not None:
        await waits_repo.touch(session, attempt.here)
        await session.commit()


async def right(session: AsyncSession, attempt: Attempt | None) -> None:
    if attempt is None:
        return
    await waits_repo.forget(session, attempt.here)
    if not attempt.known:
        await waits_repo.give_back(session, attempt.everywhere)


async def owner_is_here(session: AsyncSession, user: User, agent: str | None) -> None:
    """A link from the account's own mailbox was used: this is their place from now on, even
    while others go on guessing."""
    settings: Settings = session.info["settings"]
    network = session.info.get("network", "")
    await waits_repo.forget(session, _key(settings, user.email, network))
    await security_events.place_known(session, user.id, "reset", agent)


async def purge(session: AsyncSession) -> None:
    await waits_repo.purge(session, timedelta(days=1), MAIL_EVERY)

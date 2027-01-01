"""Failed sign-ins and the wait that follows them. All by the database's clock, which every
process shares."""

from datetime import timedelta

from sqlalchemy import case, delete, exists, extract, func, literal, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SignIn, SignInWait, User

NOW = func.clock_timestamp()


async def take(
    session: AsyncSession, key: str, *, free: int, first: int, most: int, forget: timedelta
) -> tuple[int, int]:
    """Counts a try as failed before it is made, so that many at once cannot slip through.
    Returns (failures, 0), or (0, seconds to wait) and changes nothing. After `free` failures each
    one doubles the wait, from `first` seconds up to `most`."""
    failures = case((SignInWait.last_at < NOW - forget, 1), else_=SignInWait.failures + 1)
    steps = func.least(failures - free, 20)
    seconds = case((failures < free, 0), else_=func.least(most, first * func.power(2, steps)))
    count = await session.scalar(
        insert(SignInWait)
        .values(key=key, failures=1, wait_until=NOW, last_at=NOW)
        .on_conflict_do_update(
            index_elements=[SignInWait.key],
            set_={
                "failures": failures,
                "wait_until": NOW + seconds * literal(timedelta(seconds=1)),
                "last_at": NOW,
            },
            where=SignInWait.wait_until <= NOW,
        )
        .returning(SignInWait.failures)
    )
    if count is not None:
        return count, 0
    left = await session.scalar(
        select(func.ceil(extract("epoch", SignInWait.wait_until - NOW))).where(
            SignInWait.key == key
        )
    )
    return 0, max(1, int(left or 1))


async def forget(session: AsyncSession, key: str) -> None:
    await session.execute(delete(SignInWait).where(SignInWait.key == key))


async def give_back(session: AsyncSession, key: str) -> None:
    """The try that was counted was a right one."""
    await session.execute(
        update(SignInWait)
        .where(SignInWait.key == key, SignInWait.failures > 0)
        .values(failures=SignInWait.failures - 1)
    )


async def touch(session: AsyncSession, key: str) -> None:
    await session.execute(update(SignInWait).where(SignInWait.key == key).values(last_at=NOW))


async def may_mail(session: AsyncSession, key: str, every: timedelta) -> bool:
    """True once in that time, whoever asks and however many ask at once."""
    marked = await session.scalar(
        update(SignInWait)
        .where(
            SignInWait.key == key,
            or_(SignInWait.mailed_at.is_(None), SignInWait.mailed_at < NOW - every),
        )
        .values(mailed_at=NOW)
        .returning(SignInWait.key)
    )
    return marked is not None


async def been_here(session: AsyncSession, email: str, network: str) -> bool:
    """Whether this account was opened from this network before, as far as that is kept."""
    known = (
        select(SignIn.id)
        .join(User, User.id == SignIn.user_id)
        .where(User.email == email, SignIn.ok.is_(True), SignIn.network == network)
    )
    return bool(network) and bool(await session.scalar(select(exists(known))))


async def purge(session: AsyncSession, quiet: timedelta, mailed: timedelta) -> None:
    await session.execute(
        delete(SignInWait).where(
            SignInWait.last_at < NOW - quiet,
            or_(SignInWait.mailed_at.is_(None), SignInWait.mailed_at < NOW - mailed),
        )
    )

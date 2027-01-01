import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User


async def get_by_email(session: AsyncSession, email: str) -> User | None:
    return await session.scalar(select(User).where(User.email == email.lower()))


async def get_by_id(session: AsyncSession, user_id: uuid.UUID) -> User | None:
    return await session.get(User, user_id)


async def lock(session: AsyncSession, user_id: uuid.UUID) -> None:
    """Until the end of the transaction. Rows that refer to this one can still be added."""
    await session.execute(select(User.id).where(User.id == user_id).with_for_update(key_share=True))


async def create(session: AsyncSession, email: str, password_hash: str, display_name: str) -> User:
    user = User(email=email.lower(), password_hash=password_hash, display_name=display_name)
    session.add(user)
    await session.flush()
    return user

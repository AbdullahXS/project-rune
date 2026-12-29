"""Reading the security log: the owner's view of an organisation, a person's view of their own."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SecurityLog, SignIn
from app.repositories import activity as activity_repo
from app.repositories import security as security_repo
from app.services import access
from app.services.pagination import decode_cursor, page


async def read(
    session: AsyncSession,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    kinds: list[str],
    limit: int,
    cursor: str | None,
) -> tuple[list[SecurityLog], str | None]:
    after = decode_cursor(cursor)
    await access.authorize_org(session, user_id, org_id, "owner")
    rows = await security_repo.page(session, org_id, kinds, limit + 1, after)
    rows, next_cursor = page(rows, limit)
    people = {r.actor_id for r in rows if r.actor_id}
    people |= {r.object_id for r in rows if r.object_id and r.object_type == "user"}
    names = await activity_repo.names_of(session, people)
    for row in rows:
        row.actor_name = names.get(row.actor_id)
        row.object_name = names.get(row.object_id) if row.object_type == "user" else None
    return rows, next_cursor


async def sign_ins(session: AsyncSession, user_id: uuid.UUID) -> list[SignIn]:
    return await security_repo.sign_ins(session, user_id, 50)

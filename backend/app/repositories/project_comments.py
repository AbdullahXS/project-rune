import uuid

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import ProjectComment, User


async def of_project(
    session: AsyncSession, org_id: uuid.UUID, project_id: uuid.UUID
) -> list[tuple[ProjectComment, str]]:
    """Oldest first, each with the name of its author. A removed one only while it has answers."""
    answer = aliased(ProjectComment)
    answered = (
        select(answer.id)
        .where(answer.parent_id == ProjectComment.id, answer.deleted_at.is_(None))
        .exists()
    )
    stmt = (
        select(ProjectComment, User.display_name)
        .join(User, User.id == ProjectComment.author_id)
        .where(
            ProjectComment.org_id == org_id,
            ProjectComment.project_id == project_id,
            or_(ProjectComment.deleted_at.is_(None), answered),
        )
        .order_by(ProjectComment.created_at, ProjectComment.id)
    )
    return [(c, name) for c, name in (await session.execute(stmt)).all()]


async def talkers(session: AsyncSession, thread: ProjectComment) -> set[uuid.UUID]:
    """Everybody who wrote in this thread."""
    stmt = select(ProjectComment.author_id).where(
        ProjectComment.org_id == thread.org_id,
        or_(ProjectComment.id == thread.id, ProjectComment.parent_id == thread.id),
        ProjectComment.deleted_at.is_(None),
    )
    return set((await session.scalars(stmt)).all())

"""Comments between colleagues in a project: on the project, a page or an element.

Internal: guests get 403, as with the discussion of a job. Whoever may see the workspace may read;
writing needs `comment`, and a manager may remove what others wrote.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Project, ProjectComment
from app.repositories import activity as activity_repo
from app.repositories import base as repo
from app.repositories import project_comments as comment_repo
from app.services import access, live, members
from app.services.access import OrgContext
from app.services.activity_service import notify, record_activity


async def _shared(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, level: str
) -> tuple[Project, OrgContext]:
    project, ctx = await access.authorize_project(session, user_id, project_id, level)
    if ctx is None:
        raise AppError(409, "personal_project", "Share the project with your organisation first")
    access.require_staff(ctx)
    return project, ctx


async def _find(session: AsyncSession, project: Project, comment_id: uuid.UUID) -> ProjectComment:
    row = await repo.get_in_org(session, ProjectComment, project.org_id, comment_id)
    if row is None or row.project_id != project.id or row.deleted_at is not None:
        raise access.not_found("Comment not found")
    return row


async def _tell(session: AsyncSession, project: Project) -> None:
    """Open editors ask again."""
    await live.publish(
        session,
        "comments",
        org_id=project.org_id,
        workspace_id=project.workspace_id,
        object_type="comment",
        object_id=project.id,
        staff_only=True,
    )


async def _named(session: AsyncSession, row: ProjectComment) -> dict[str, Any]:
    names = await activity_repo.names_of(session, {row.author_id})
    return _out(row, names.get(row.author_id))


def _out(row: ProjectComment, name: str | None) -> dict[str, Any]:
    return {c.key: getattr(row, c.key) for c in ProjectComment.__table__.columns} | {
        "author_name": name
    }


async def _notify(
    session: AsyncSession,
    ctx: OrgContext,
    project: Project,
    comment: ProjectComment,
    people: set[uuid.UUID],
    kind: str,
    words: str,
) -> None:
    names = await activity_repo.names_of(session, {ctx.user_id})
    who = names.get(ctx.user_id) or "Somebody"
    await notify(
        session,
        user_ids=people - {ctx.user_id},
        org_id=ctx.org_id,
        kind=kind,
        title=f"{who} {words} {project.name}",
        body=comment.body[:300],
        object_type="comment",
        object_id=comment.id,
        path=f"#/b/{ctx.org_id}/comment/{comment.id}",
    )


async def talk(session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID) -> dict[str, Any]:
    project, ctx = await access.authorize_project(session, user_id, project_id)
    if ctx is None:
        return {
            "org_id": None,
            "can_comment": False,
            "can_manage": False,
            "people": [],
            "comments": [],
        }
    access.require_staff(ctx)
    workspace, level = await access.authorize_workspace(session, ctx, project.workspace_id)
    people = await members.staff_of(session, ctx, workspace)
    rows = await comment_repo.of_project(session, ctx.org_id, project.id)
    return {
        "org_id": ctx.org_id,
        "can_comment": level != "view" and workspace.archived_at is None,
        "can_manage": ctx.at_least("manager"),
        "people": [{"user_id": uid, "name": name or "Member"} for uid, name in people],
        "comments": [_out(row, name) for row, name in rows],
    }


async def one(
    session: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID, comment_id: uuid.UUID
) -> dict[str, Any]:
    """Where a notice leads to: the project and the place in it."""
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    row = await repo.get_in_org(session, ProjectComment, org_id, comment_id)
    if row is None or row.deleted_at is not None:
        raise access.not_found("Comment not found")
    await _shared(session, user_id, row.project_id, "view")
    return await _named(session, row)


async def add(
    session: AsyncSession,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    *,
    body: str,
    mentions: list[uuid.UUID],
    parent_id: uuid.UUID | None,
    page_id: str | None,
    node_id: str | None,
) -> dict[str, Any]:
    project, ctx = await _shared(session, user_id, project_id, "comment")
    thread = None
    if parent_id is not None:
        # Something removed that others have answered can still be answered.
        thread = await repo.get_in_org(session, ProjectComment, ctx.org_id, parent_id)
        if thread is None or thread.project_id != project.id or thread.parent_id is not None:
            raise access.not_found("Comment not found")
    named = await members.who_can_see(session, ctx, project.workspace_id, mentions)
    comment = await repo.add(
        session,
        ProjectComment(
            org_id=ctx.org_id,
            project_id=project.id,
            parent_id=parent_id,
            page_id=None if thread else page_id,
            node_id=None if thread else node_id,
            author_id=user_id,
            body=body,
            mentions=[m for m in dict.fromkeys(mentions) if m in named],
        ),
    )
    await _notify(session, ctx, project, comment, named, "mention", "mentioned you in")
    if thread is not None:
        if thread.resolved_at is not None:
            await repo.update(session, thread, {"resolved_at": None, "resolved_by": None})
        # Whoever lost access since is not told what is being said.
        others = await members.who_can_see(
            session, ctx, project.workspace_id, await comment_repo.talkers(session, thread)
        )
        await _notify(
            session, ctx, project, comment, others - named, "comment.answered", "answered in"
        )
    await record_activity(
        session,
        org_id=ctx.org_id,
        actor_id=user_id,
        verb="project.commented",
        object_type="comment",
        object_id=comment.id,
        workspace_id=project.workspace_id,
        meta={"name": project.name},
        staff_only=True,
    )
    await _tell(session, project)
    return await _named(session, comment)


async def edit(
    session: AsyncSession,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: str,
    mentions: list[uuid.UUID],
) -> dict[str, Any]:
    project, ctx = await _shared(session, user_id, project_id, "comment")
    comment = await _find(session, project, comment_id)
    if comment.author_id != user_id:
        raise access.forbidden("You can only edit your own comments")
    named = await members.who_can_see(session, ctx, project.workspace_id, mentions)
    new = named - set(comment.mentions)
    await repo.update(
        session,
        comment,
        {
            "body": body,
            "mentions": [m for m in dict.fromkeys(mentions) if m in named],
            "edited_at": datetime.now(UTC),
        },
    )
    await _notify(session, ctx, project, comment, new, "mention", "mentioned you in")
    await _tell(session, project)
    return await _named(session, comment)


async def resolve(
    session: AsyncSession,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    comment_id: uuid.UUID,
    done: bool,
) -> dict[str, Any]:
    project, _ = await _shared(session, user_id, project_id, "comment")
    comment = await repo.get_in_org(session, ProjectComment, project.org_id, comment_id)
    if comment is None or comment.project_id != project.id or comment.parent_id is not None:
        raise access.not_found("Comment not found")
    if done != (comment.resolved_at is not None):
        values = {
            "resolved_at": datetime.now(UTC) if done else None,
            "resolved_by": user_id if done else None,
        }
        await repo.update(session, comment, values)
        await _tell(session, project)
    return await _named(session, comment)


async def remove(
    session: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID, comment_id: uuid.UUID
) -> None:
    project, ctx = await _shared(session, user_id, project_id, "comment")
    comment = await _find(session, project, comment_id)
    if comment.author_id != user_id and not ctx.at_least("manager"):
        raise access.forbidden("You can only remove your own comments")
    await repo.update(
        session, comment, {"body": "", "mentions": [], "deleted_at": datetime.now(UTC)}
    )
    await _tell(session, project)

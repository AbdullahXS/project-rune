import uuid
from datetime import datetime

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, uuid_pk
from app.models.organisation import org_fk
from app.models.production import moment, ref, stamp, text_field, uuid_list


class ProjectComment(Base):
    """What colleagues say to each other in an open project. Clients never see it; what they say
    is a `ReviewComment`."""

    __tablename__ = "project_comments"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    project_id: Mapped[uuid.UUID] = ref("projects", index=True)
    # Answers belong to the first comment, which alone has a place and can be done.
    parent_id: Mapped[uuid.UUID | None] = ref("project_comments")
    page_id: Mapped[str | None] = mapped_column(String(64))
    node_id: Mapped[str | None] = mapped_column(String(64))
    body: Mapped[str] = text_field()
    mentions: Mapped[list[uuid.UUID]] = uuid_list()
    author_id: Mapped[uuid.UUID] = ref("users")
    resolved_at: Mapped[datetime | None] = stamp()
    resolved_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    edited_at: Mapped[datetime | None] = stamp()
    deleted_at: Mapped[datetime | None] = stamp()
    created_at: Mapped[datetime] = moment(clock=True)

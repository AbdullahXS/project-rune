import uuid
from datetime import datetime

from sqlalchemy import String, UniqueConstraint
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_col, uuid_pk
from app.models.organisation import org_fk
from app.models.production import moment, ref


class Presence(Base):
    """One open tab on a cloud project. Rows that stop being refreshed are gone."""

    __tablename__ = "presence"
    __table_args__ = (UniqueConstraint("project_id", "user_id", "tab_id"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    project_id: Mapped[uuid.UUID] = ref("projects")
    user_id: Mapped[uuid.UUID] = ref("users")
    tab_id: Mapped[str] = mapped_column(String(40))
    page_id: Mapped[str] = mapped_column(String(64), default="", server_default="")
    # Ids of elements, for the others to see where this person works.
    selected: Mapped[list[str]] = mapped_column(
        ARRAY(String(64)), default=list, server_default="{}"
    )
    can_edit: Mapped[bool] = mapped_column(default=False, server_default="false")
    seen_at: Mapped[datetime] = moment(clock=True)
    created_at: Mapped[datetime] = created_at_col()

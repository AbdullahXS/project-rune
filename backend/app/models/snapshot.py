import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Enum, ForeignKey, Index, Integer, String, desc
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_col, uuid_pk


class SnapshotReason(enum.StrEnum):
    manual = "manual"
    auto = "auto"
    pre_ai = "pre_ai"


class ProjectSnapshot(Base):
    __tablename__ = "project_snapshots"
    __table_args__ = (Index("ix_snapshots_project_created", "project_id", desc("created_at")),)

    id: Mapped[uuid.UUID] = uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    revision: Mapped[int] = mapped_column(Integer)
    label: Mapped[str] = mapped_column(String(200), default="")
    reason: Mapped[SnapshotReason] = mapped_column(
        Enum(
            SnapshotReason,
            native_enum=False,
            length=16,
            create_constraint=True,
            name="snapshot_reason",
            values_callable=lambda e: [m.value for m in e],
        )
    )
    document: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # Whose work it is: the server keeps a version when the next person saves. Null when unknown.
    changed_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = created_at_col()

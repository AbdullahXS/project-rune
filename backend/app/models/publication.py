"""Published sites: the address, its kept versions, their files, abuse reports (ADR-0029), and
what visitors leave: form messages and visit counts (ADR-0035)."""

import uuid
from datetime import date, datetime

from sqlalchemy import ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_col, uuid_pk
from app.models.production import ref, stamp


def _org() -> Mapped[uuid.UUID | None]:
    """Null for a personal project's site."""
    return mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True)


class Publication(Base):
    __tablename__ = "publications"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID | None] = _org()
    project_id: Mapped[uuid.UUID] = ref("projects", unique=True)
    name: Mapped[str] = mapped_column(String(40), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(200))
    password_version: Mapped[int] = mapped_column(default=0, server_default="0")
    indexable: Mapped[bool] = mapped_column(default=False, server_default="false")
    # The version on show; null while unpublished.
    live_number: Mapped[int | None]
    # Counts on when versions are deleted, so no number means two things.
    last_number: Mapped[int] = mapped_column(default=0, server_default="0")
    published_at: Mapped[datetime | None] = stamp()
    published_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    unpublished_at: Mapped[datetime | None] = stamp()
    unpublished_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    count_visits: Mapped[bool] = mapped_column(default=False, server_default="false")
    # How long a form message is kept.
    message_days: Mapped[int] = mapped_column(default=90, server_default="90")
    # Set by the server's operator; the publisher cannot lift it.
    blocked_at: Mapped[datetime | None] = stamp()
    created_at: Mapped[datetime] = created_at_col()


class PublicationVersion(Base):
    __tablename__ = "publication_versions"
    __table_args__ = (UniqueConstraint("publication_id", "number"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID | None] = _org()
    publication_id: Mapped[uuid.UUID] = ref("publications")
    number: Mapped[int]
    home: Mapped[str] = mapped_column(String(100))
    bytes: Mapped[int]
    # Which exporter made it, by its own account: 0 is from before pictures were cut and cleaned.
    exporter: Mapped[int] = mapped_column(default=0, server_default="0")
    # The forms of this version, by the key their page sends: what a message is checked against.
    forms: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    created_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    created_at: Mapped[datetime] = created_at_col()


class PublishedFile(Base):
    __tablename__ = "published_files"
    __table_args__ = (UniqueConstraint("version_id", "path"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID | None] = _org()
    version_id: Mapped[uuid.UUID] = ref("publication_versions")
    path: Mapped[str] = mapped_column(String(200))
    blob_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("blobs.id"), index=True)
    created_at: Mapped[datetime] = created_at_col()


class PublicationReport(Base):
    __tablename__ = "publication_reports"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID | None] = _org()
    publication_id: Mapped[uuid.UUID] = ref("publications", index=True)
    reason: Mapped[str] = mapped_column(Text)
    resolved_at: Mapped[datetime | None] = stamp()
    created_at: Mapped[datetime] = created_at_col()


class FormMessage(Base):
    """What a visitor sent. Nothing about the visitor."""

    __tablename__ = "form_messages"
    __table_args__ = (Index("ix_form_messages_publication_id", "publication_id", "created_at"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID | None] = _org()
    publication_id: Mapped[uuid.UUID] = ref("publications")
    page: Mapped[str] = mapped_column(String(100))
    # [[label, what was typed], ...]
    answers: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[datetime] = created_at_col()


class VisitCount(Base):
    """How often a page was asked for on a day. No visitor in it."""

    __tablename__ = "visit_counts"
    __table_args__ = (UniqueConstraint("publication_id", "day", "page"),)

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID | None] = _org()
    publication_id: Mapped[uuid.UUID] = ref("publications")
    day: Mapped[date]
    page: Mapped[str] = mapped_column(String(100))
    views: Mapped[int]
    created_at: Mapped[datetime] = created_at_col()

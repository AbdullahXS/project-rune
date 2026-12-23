"""Reviews over immutable snapshots, and share links for people without accounts."""

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, Double, Index, String, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_col, uuid_pk
from app.models.organisation import org_fk
from app.models.production import moment, ref, stamp, text_field


class Review(Base):
    __tablename__ = "reviews"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    workspace_id: Mapped[uuid.UUID] = ref("workspaces")
    project_id: Mapped[uuid.UUID] = ref("projects", index=True)
    job_id: Mapped[uuid.UUID | None] = ref("jobs", "SET NULL")
    snapshot_id: Mapped[uuid.UUID] = ref("project_snapshots", "RESTRICT")
    title: Mapped[str] = text_field(200)
    round: Mapped[int] = mapped_column(default=1, server_default="1")
    status: Mapped[str] = text_field(20, "open")
    policy: Mapped[str] = text_field(4, "all")
    due_date: Mapped[date | None] = mapped_column(Date)
    content_hash: Mapped[str] = text_field(64)
    previous_id: Mapped[uuid.UUID | None] = ref("reviews", "SET NULL")
    created_by: Mapped[uuid.UUID] = ref("users")
    decided_at: Mapped[datetime | None] = stamp()
    due_soon_sent_at: Mapped[datetime | None] = stamp()
    created_at: Mapped[datetime] = created_at_col()


class ReviewAsset(Base):
    __tablename__ = "review_assets"
    __table_args__ = (
        UniqueConstraint("review_id", "blob_id", name="uq_review_assets_review_blob"),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    review_id: Mapped[uuid.UUID] = ref("reviews")
    blob_id: Mapped[uuid.UUID] = ref("blobs", "RESTRICT")
    created_at: Mapped[datetime] = created_at_col()


class Reviewer(Base):
    __tablename__ = "review_reviewers"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    review_id: Mapped[uuid.UUID] = ref("reviews", index=True)
    user_id: Mapped[uuid.UUID | None] = ref("users")
    email: Mapped[str] = text_field(320, "")
    name: Mapped[str] = text_field(200, "")
    via_link_id: Mapped[uuid.UUID | None]
    created_at: Mapped[datetime] = moment(clock=True)


class ReviewDecision(Base):
    __tablename__ = "review_decisions"
    __table_args__ = (
        Index(
            "uq_review_decisions_current",
            "reviewer_id",
            unique=True,
            postgresql_where=text("superseded_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    review_id: Mapped[uuid.UUID] = ref("reviews", index=True)
    reviewer_id: Mapped[uuid.UUID] = ref("review_reviewers")
    decision: Mapped[str] = text_field(20)
    note: Mapped[str] = text_field(default="")
    superseded_at: Mapped[datetime | None] = stamp()
    created_at: Mapped[datetime] = moment(clock=True)


class ShareLink(Base):
    __tablename__ = "share_links"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    workspace_id: Mapped[uuid.UUID] = ref("workspaces")
    kind: Mapped[str] = text_field(8)
    review_id: Mapped[uuid.UUID | None] = ref("reviews")
    delivery_id: Mapped[uuid.UUID | None] = ref("deliveries")
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    permissions: Mapped[list[str]] = mapped_column(ARRAY(String(10)))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = stamp()
    passcode_hash: Mapped[str | None] = mapped_column(String(255))
    failed_attempts: Mapped[int] = mapped_column(default=0, server_default="0")
    locked_until: Mapped[datetime | None] = stamp()
    recipient_name: Mapped[str] = text_field(200, "")
    recipient_email: Mapped[str] = text_field(320, "")
    reviewer_id: Mapped[uuid.UUID | None] = ref("review_reviewers")
    created_by: Mapped[uuid.UUID] = ref("users")
    last_used_at: Mapped[datetime | None] = stamp()
    created_at: Mapped[datetime] = created_at_col()


class ReviewComment(Base):
    __tablename__ = "review_comments"

    id: Mapped[uuid.UUID] = uuid_pk()
    org_id: Mapped[uuid.UUID] = org_fk()
    review_id: Mapped[uuid.UUID] = ref("reviews", index=True)
    parent_id: Mapped[uuid.UUID | None] = ref("review_comments")
    page_id: Mapped[str | None] = mapped_column(String(64))
    node_id: Mapped[str | None] = mapped_column(String(64))
    x: Mapped[float | None] = mapped_column(Double)
    y: Mapped[float | None] = mapped_column(Double)
    body: Mapped[str] = text_field()
    internal: Mapped[bool] = mapped_column(default=False, server_default="false")
    author_id: Mapped[uuid.UUID | None] = ref("users")
    reviewer_id: Mapped[uuid.UUID | None] = ref("review_reviewers", "SET NULL")
    link_id: Mapped[uuid.UUID | None]
    author_name: Mapped[str] = text_field(200, "")
    author_email: Mapped[str] = text_field(320, "")
    resolved_at: Mapped[datetime | None] = stamp()
    resolved_by: Mapped[uuid.UUID | None] = ref("users", "SET NULL")
    edited_at: Mapped[datetime | None] = stamp()
    deleted_at: Mapped[datetime | None] = stamp()
    created_at: Mapped[datetime] = moment(clock=True)

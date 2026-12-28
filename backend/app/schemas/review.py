"""Reviews, share links and the public share surface."""

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field

from app.schemas.org import FromRow, Name
from app.schemas.production import Body

ReviewStatus = Literal["open", "approved", "changes_requested", "superseded", "cancelled"]
Decision = Literal["approved", "changes_requested"]
Permission = Literal["view", "comment", "approve", "download"]
PersonName = Field(min_length=1, max_length=200)


class ExternalReviewer(BaseModel):
    name: str = PersonName
    email: EmailStr


class ReviewCreate(BaseModel):
    project_id: uuid.UUID
    job_id: uuid.UUID | None = None
    title: Name
    policy: Literal["all", "any"] = "all"
    due_date: date | None = None
    member_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    external: list[ExternalReviewer] = Field(default_factory=list, max_length=20)
    link_expires_in_days: int = Field(default=14, ge=1, le=365)


class RoundCreate(BaseModel):
    due_date: date | None = None
    link_expires_in_days: int = Field(default=14, ge=1, le=365)


class ReviewOut(FromRow):
    id: uuid.UUID
    workspace_id: uuid.UUID
    project_id: uuid.UUID
    job_id: uuid.UUID | None
    snapshot_id: uuid.UUID
    title: str
    round: int
    status: ReviewStatus
    policy: str
    due_date: date | None
    previous_id: uuid.UUID | None
    created_by: uuid.UUID
    created_at: datetime
    decided_at: datetime | None


class IssuedLink(BaseModel):
    """The token is shown here once; only its hash is stored."""

    link_id: uuid.UUID
    recipient_email: str
    token: str
    email_queued: bool


class ReviewCreated(ReviewOut):
    links: list[IssuedLink]


class ReviewerOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID | None
    name: str
    email: str
    verified: bool  # false: the identity is self-declared by an external person
    decision: Decision | None


class DecisionOut(FromRow):
    id: uuid.UUID
    reviewer_id: uuid.UUID
    decision: Decision
    note: str
    superseded_at: datetime | None
    created_at: datetime


class ReviewDetail(ReviewOut):
    reviewers: list[ReviewerOut]
    history: list[DecisionOut]


class ReviewPage(BaseModel):
    items: list[ReviewOut]
    next_cursor: str | None = None


class DecisionIn(BaseModel):
    decision: Decision
    note: str = Field(default="", max_length=5000)


class Anchor(BaseModel):
    page_id: str | None = Field(default=None, max_length=64)
    node_id: str | None = Field(default=None, max_length=64)
    x: float | None = Field(default=None, ge=0, le=100)  # percent of the page
    y: float | None = Field(default=None, ge=0, le=100)


class CommentIn(Anchor):
    body: Body
    parent_id: uuid.UUID | None = None
    internal: bool = False


class CommentEdit(BaseModel):
    body: Body


class CommentOut(BaseModel):
    id: uuid.UUID
    parent_id: uuid.UUID | None
    page_id: str | None
    node_id: str | None
    x: float | None
    y: float | None
    body: str
    internal: bool
    author_id: uuid.UUID | None
    author_name: str
    author_email: str
    verified: bool
    resolved: bool
    deleted: bool
    created_at: datetime
    edited_at: datetime | None


class EarlierComment(BaseModel):
    """A comment of an earlier round, and whether its part differs in this one."""

    id: uuid.UUID
    review_id: uuid.UUID
    round: int
    body: str
    author_name: str
    internal: bool
    resolved: bool
    part: str
    state: Literal["changed", "unchanged", "removed", "unplaced"]


class ResolveIn(BaseModel):
    resolved: bool


class LinkCreate(BaseModel):
    permissions: list[Permission] = Field(min_length=1, max_length=4)
    expires_in_days: int = Field(default=14, ge=1, le=365)
    passcode: str | None = Field(default=None, min_length=6, max_length=128)
    recipient_name: str = Field(default="", max_length=200)
    recipient_email: EmailStr | None = None


class LinkOut(FromRow):
    id: uuid.UUID
    kind: str
    review_id: uuid.UUID | None
    delivery_id: uuid.UUID | None
    permissions: list[str]
    expires_at: datetime
    revoked_at: datetime | None
    recipient_name: str
    recipient_email: str
    has_passcode: bool = False
    last_used_at: datetime | None
    created_at: datetime


class LinkCreated(LinkOut):
    token: str
    email_queued: bool


# Public (share link) surface: only what the recipient needs.


class SharedItem(BaseModel):
    id: uuid.UUID
    path: str
    format: str
    width: int | None
    height: int | None
    bytes: int
    sha256: str
    approval_status: str


class SharedReview(BaseModel):
    title: str
    project_name: str
    round: int
    status: ReviewStatus
    due_date: date | None


class SharedDelivery(BaseModel):
    title: str
    message: str
    sent_at: datetime
    archive_ready: bool
    items: list[SharedItem]
    replaced_at: datetime | None


class SharedOut(BaseModel):
    kind: Literal["review", "delivery"]
    organisation_name: str
    permissions: list[Permission]
    expires_at: datetime
    recipient_name: str
    show_platform_badge: bool
    review: SharedReview | None = None
    delivery: SharedDelivery | None = None


class SharedDocument(BaseModel):
    document: dict[str, Any]


class Identity(BaseModel):
    """Self-declared: never treated as proof of who someone is."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    email: EmailStr | None = None


class SharedCommentIn(Anchor, Identity):
    body: Body
    parent_id: uuid.UUID | None = None


class SharedCommentOut(BaseModel):
    id: uuid.UUID
    parent_id: uuid.UUID | None
    page_id: str | None
    node_id: str | None
    x: float | None
    y: float | None
    body: str
    author_name: str
    verified: bool
    resolved: bool
    mine: bool
    created_at: datetime
    edited_at: datetime | None


class SharedDecisionIn(Identity):
    decision: Decision
    note: str = Field(default="", max_length=5000)


class SharedDecisionOut(BaseModel):
    decision: Decision
    review_status: ReviewStatus


class ReceiptOut(BaseModel):
    received_at: datetime

"""Reviews, share links and the public share surface."""

import uuid
from datetime import date, datetime
from typing import Any, Literal, Self

from pydantic import BaseModel, EmailStr, Field, model_validator

from app.schemas.org import FromRow, Name
from app.schemas.production import Body

ReviewStatus = Literal["open", "approved", "changes_requested", "superseded", "cancelled"]
Decision = Literal["approved", "changes_requested"]
Permission = Literal["view", "comment", "approve", "download"]
PersonName = Field(min_length=1, max_length=200)


class ExternalReviewer(BaseModel):
    name: str = PersonName
    email: EmailStr


MAX_FILM_MS = 24 * 60 * 60 * 1000


class FilmCreate(BaseModel):
    """What the uploaded file shows. The film itself arrived in pieces (`/uploads`)."""

    upload_id: uuid.UUID
    project_id: uuid.UUID
    composition_id: str = Field(min_length=1, max_length=64)
    name: Name
    width: int = Field(ge=1, le=16384)
    height: int = Field(ge=1, le=16384)
    fps: float = Field(gt=0, le=240)
    duration_ms: int = Field(ge=1, le=MAX_FILM_MS)
    subtitles: str = Field(default="", max_length=1_000_000)  # WebVTT


class TicketIn(BaseModel):
    """The ticket the player has now. It goes on if it is still good."""

    ticket: str | None = Field(default=None, max_length=100)


class TicketOut(BaseModel):
    ticket: str  # for GET /play/{ticket}
    seconds: int


class FilmAdded(BaseModel):
    id: uuid.UUID


class FilmOut(FromRow):
    id: uuid.UUID
    composition_id: str
    name: str
    width: int
    height: int
    fps: float
    duration_ms: int
    subtitles: str
    bytes: int
    mime: str
    round: int  # the round it was made for


class ViewCreate(BaseModel):
    """`project_id` and its `revision` for a review about to be opened, or an open `review_id`."""

    upload_id: uuid.UUID
    project_id: uuid.UUID | None = None
    revision: int | None = None
    review_id: uuid.UUID | None = None


class ViewAdded(BaseModel):
    id: uuid.UUID


class ReviewCreate(BaseModel):
    project_id: uuid.UUID
    job_id: uuid.UUID | None = None
    title: Name
    policy: Literal["all", "any"] = "all"
    due_date: date | None = None
    member_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    external: list[ExternalReviewer] = Field(default_factory=list, max_length=20)
    link_expires_in_days: int = Field(default=14, ge=1, le=365)
    film_ids: list[uuid.UUID] = Field(default_factory=list, max_length=20)
    view_id: uuid.UUID | None = None  # without one, links wait until it is added


class RoundCreate(BaseModel):
    due_date: date | None = None
    film_ids: list[uuid.UUID] = Field(default_factory=list, max_length=20)
    view_id: uuid.UUID | None = None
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
    films: list[FilmOut]
    shown_pages: list[str] | None  # what links show; null: nothing until it is prepared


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
    # In a film: a moment, or a range with an end.
    composition_id: str | None = Field(default=None, max_length=64)
    start_ms: int | None = Field(default=None, ge=0, le=MAX_FILM_MS)
    end_ms: int | None = Field(default=None, ge=0, le=MAX_FILM_MS)

    @model_validator(mode="after")
    def time_in_a_film(self) -> Self:
        if (self.composition_id is None) != (self.start_ms is None):
            raise ValueError("composition_id and start_ms go together")
        if self.end_ms is not None and (self.start_ms is None or self.end_ms <= self.start_ms):
            raise ValueError("end_ms has to be after start_ms")
        return self


class CommentIn(Anchor):
    body: Body
    parent_id: uuid.UUID | None = None
    internal: bool = False


class CommentEdit(BaseModel):
    body: Body


class ObjectChange(BaseModel):
    """One element, page or film layer that differs between two versions."""

    page_id: str | None
    composition_id: str | None
    node_id: str | None
    start_ms: int | None = None  # when a layer of a film is seen
    end_ms: int | None = None
    kind: str = ""  # page, film, or the type of the element or layer; empty in old records
    label: str
    change: Literal["changed", "added", "removed"]
    what: list[str]  # words, content, place, size, colour, look, motion, order
    before: str  # its words, when they differ
    after: str


class ChangeRecord(BaseModel):
    """What was changed for a comment when it was resolved."""

    objects: list[ObjectChange]
    total: int
    created_at: datetime


class CommentOut(BaseModel):
    id: uuid.UUID
    parent_id: uuid.UUID | None
    page_id: str | None
    node_id: str | None
    x: float | None
    y: float | None
    composition_id: str | None
    start_ms: int | None
    end_ms: int | None
    body: str
    internal: bool
    author_id: uuid.UUID | None
    author_name: str
    author_email: str
    verified: bool
    resolved: bool
    deleted: bool
    changed: ChangeRecord | None = None
    created_at: datetime
    edited_at: datetime | None


class EarlierComment(BaseModel):
    """A comment of an earlier round, and what differs in this one about its part."""

    id: uuid.UUID
    review_id: uuid.UUID
    round: int
    body: str
    author_name: str
    internal: bool
    resolved: bool
    part: str
    state: Literal["changed", "unchanged", "removed", "unplaced"]
    page_id: str | None
    node_id: str | None
    x: float | None
    y: float | None
    composition_id: str | None
    start_ms: int | None
    end_ms: int | None
    changes: list[ObjectChange]


class EarlierOut(BaseModel):
    since: int | None  # the round `others` is compared with; null: there is none to compare with
    entries: list[EarlierComment]
    others: list[ObjectChange]  # belongs to none of the comments; at most 200
    total: int  # of the others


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


class LinkMaker(BaseModel):
    id: uuid.UUID
    name: str
    status: Literal["active", "suspended", "left"]


class OpenLink(LinkOut):
    target_id: uuid.UUID
    title: str
    workspace_name: str
    client_name: str | None
    maker: LinkMaker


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
    has_preview: bool
    approval_status: str
    renewed_at: datetime | None  # when a new version of this file was sent; null: the first


class SharedReview(BaseModel):
    title: str
    project_name: str
    round: int
    status: ReviewStatus
    due_date: date | None
    films: list[FilmOut]  # of this round, then of the earlier rounds this person was asked in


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
    contact_email: str
    privacy_url: str
    show_platform_badge: bool
    review: SharedReview | None = None
    delivery: SharedDelivery | None = None


class SharedDocument(BaseModel):
    document: dict[str, Any]


class SharedFont(BaseModel):
    family: str
    weights: list[int]


class SharedPage(BaseModel):
    id: str
    name: str
    width: int
    height: int
    fixed: bool  # otherwise as long as its content
    dir: Literal["", "ltr", "rtl"]
    root: str  # classes of its body
    fonts: list[SharedFont]
    css: str
    html: str  # its files are named `rune:…`


class SharedPages(BaseModel):
    pages: list[SharedPage]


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
    composition_id: str | None
    start_ms: int | None
    end_ms: int | None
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

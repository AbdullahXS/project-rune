import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class PublishedVersion(BaseModel):
    number: int
    created_at: datetime
    created_by: str
    bytes: int
    live: bool
    # Its pictures may still hold what a crop hides, and where photos were taken.
    before_repair: bool


class PublishedSite(BaseModel):
    name: str
    # Null when the server has no publishing address any more.
    address: str | None
    state: Literal["up", "unreachable", "off", "blocked"]
    password: bool
    indexable: bool
    published_at: datetime | None
    published_by: str
    unpublished_at: datetime | None
    unpublished_by: str
    reports: int
    count_visits: bool
    message_days: int
    versions: list[PublishedVersion]


class PublicationStatus(BaseModel):
    configured: bool
    site: PublishedSite | None


class PublicationChange(BaseModel):
    """What is left out stays as it is; an empty password removes the password."""

    name: str | None = Field(default=None, max_length=40)
    password: str | None = Field(default=None, max_length=128)
    indexable: bool | None = None
    count_visits: bool | None = None
    message_days: Literal[30, 90, 180, 365] | None = None


class Answer(BaseModel):
    label: str
    value: str


class FormMessageOut(BaseModel):
    id: uuid.UUID
    page: str
    created_at: datetime
    answers: list[Answer]


class FormMessages(BaseModel):
    total: int
    full: bool
    keep_days: int
    messages: list[FormMessageOut]


class VisitRow(BaseModel):
    day: date
    page: str
    views: int


class Visits(BaseModel):
    counting: bool
    rows: list[VisitRow]


class LinkProblem(BaseModel):
    page: str
    link: str
    problem: Literal["missing", "error", "no_answer"]


class SiteCheck(BaseModel):
    up: bool
    checked: int
    # Outside links that could not be judged: http, refused, or over the limit of one check.
    not_checked: int
    problems: list[LinkProblem]

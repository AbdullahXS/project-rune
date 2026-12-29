import uuid
from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.schemas.org import FromRow, Name, Patch
from app.schemas.review import IssuedLink
from app.services.naming import check_pattern

# The exporters of the Studio: of pages, of the whole project, of a film.
ExportFormat = Literal[
    "png",
    "jpeg",
    "webp",
    "avif",
    "tiff",
    "bmp",
    "svg",
    "pdf",
    "print",
    "pptx",
    "contact",
    "icons",
    "email",
    "sprite",
    "website",
    "react",
    "tokens",
    "rune",
    "film",
    "film-gif",
    "film-sound",
    "lottie",
]


def _pattern(value: str | None) -> str | None:
    return None if value is None else check_pattern(value)


class DeliveryCreate(BaseModel):
    workspace_id: uuid.UUID
    title: Name
    message: str = Field(default="", max_length=5000)
    job_id: uuid.UUID | None = None
    preset_id: uuid.UUID | None = None  # a naming preset
    replaces_id: uuid.UUID | None = None  # the sent delivery this is a newer version of
    naming_pattern: str | None = Field(default=None, min_length=1, max_length=200)
    folder_pattern: str | None = Field(default=None, max_length=200)

    _patterns = field_validator("naming_pattern", "folder_pattern")(_pattern)


class DeliveryUpdate(Patch):
    title: Name | None = None
    message: str | None = Field(default=None, max_length=5000)
    naming_pattern: str | None = Field(default=None, min_length=1, max_length=200)
    folder_pattern: str | None = Field(default=None, max_length=200)

    _patterns = field_validator("naming_pattern", "folder_pattern")(_pattern)


class ItemMeta(BaseModel):
    """Non-file fields of the multipart upload."""

    name: str = Field(default="", max_length=120)
    project_id: uuid.UUID | None = None
    review_id: uuid.UUID | None = None  # the approval this file claims
    width: int | None = Field(default=None, ge=1, le=100_000)
    height: int | None = Field(default=None, ge=1, le=100_000)
    page_id: str | None = Field(
        default=None, max_length=64
    )  # of the project, if made from one page
    # Of the project, if made from several pages. In a form: separated by commas.
    page_ids: list[Annotated[str, Field(max_length=64)]] = Field(default=[], max_length=1000)
    composition_id: str | None = Field(default=None, max_length=64)  # if it is a film
    scale: int | None = Field(default=None, ge=1, le=10)
    export: ExportFormat | None = None  # the Studio's exporter, to make the file again
    # Made again from the stored design of this delivered file; project and review come from it.
    from_item_id: uuid.UUID | None = None
    # The new version of this sent file, made from the design as it is now (`POST .../reissue`).
    renews_item_id: uuid.UUID | None = None
    # The revision of the design the file was made from: refused if the design moved on since.
    revision: int | None = Field(default=None, ge=1)

    @field_validator("page_ids", mode="before")
    @classmethod
    def _from_a_form(cls, value: Any) -> Any:
        return [v for v in value.split(",") if v] if isinstance(value, str) else value


class ItemFromUpload(ItemMeta):
    upload_id: uuid.UUID


class NewerVersion(BaseModel):
    id: uuid.UUID
    title: str
    sent_at: datetime


class Material(BaseModel):
    """What was recorded about one picture, font or sound. Null means unknown, never free."""

    kind: str
    name: str
    source: str | None
    author: str | None
    licence: str | None
    date: str | None
    sha256: str | None
    origin: str | None
    until: str | None = None  # the last day the licence allows


class LicenceFinding(BaseModel):
    """`ending`: within 30 days. As the credits in the design are now."""

    name: str
    kind: Literal["ended", "ending", "unknown"]
    until: date | None


class SourceOut(BaseModel):
    """The stored design a delivered file was made from, and how."""

    document: dict[str, Any]
    revision: int
    project_id: uuid.UUID
    export: ExportFormat
    page_id: str | None
    page_ids: list[str]
    composition_id: str | None
    scale: int
    name: str
    width: int | None
    height: int | None


class SentTo(BaseModel):
    name: str
    email: str


class FoundFile(BaseModel):
    """One place where a file with this hash was delivered, or is waiting to be."""

    delivery_id: uuid.UUID
    title: str
    status: Literal["draft", "ready", "sent"]
    sent_at: datetime | None
    item_id: uuid.UUID | None  # null: the file is the delivery's whole download
    path: str
    recipients: list[SentTo]
    project_name: str | None
    revision: int | None
    version_at: datetime | None
    review_round: int | None  # only when the file was sent as approved
    state: Literal["current", "changed", "replaced"] | None
    newer: NewerVersion | None


class ContentChange(BaseModel):
    kind: str
    label: str
    from_value: str
    to_value: str | None  # None: no longer in the design


FileState = Literal["current", "changed", "replaced"]


class DeliveredFile(BaseModel):
    """One file of one sent delivery, with who has it."""

    delivery_id: uuid.UUID
    title: str
    sent_at: datetime
    workspace_id: uuid.UUID
    client: str
    recipients: list[SentTo]
    item_id: uuid.UUID
    name: str
    path: str
    format: str
    width: int | None
    height: int | None
    project_id: uuid.UUID | None  # null: uploaded, or the design is gone
    project_name: str | None
    intended: bool
    state: FileState | None  # null: nothing to compare with


class FoundContent(BaseModel):
    kind: str
    label: str


class FoundDelivered(DeliveredFile):
    found: list[FoundContent]  # what in it was asked for, a few of each kind


class FoundDeliveredPage(BaseModel):
    items: list[FoundDelivered]
    next_cursor: str | None = None


class OutdatedFile(DeliveredFile):
    changes: list[ContentChange]
    remakable: bool  # by you, from the design as it is now
    draft_id: uuid.UUID | None  # a new version that is already being prepared


class Outdated(BaseModel):
    items: list[OutdatedFile]
    total: int
    unchecked: int  # designs that could not be compared in time: ask again


class ReissueIn(BaseModel):
    item_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)


class SendTogetherIn(BaseModel):
    delivery_ids: list[uuid.UUID] = Field(min_length=1, max_length=50)
    override_reason: str = Field(default="", max_length=1000)
    link_expires_in_days: int = Field(default=30, ge=1, le=365)
    old_links: bool = True
    same_recipients: bool = True


class IntendedIn(BaseModel):
    intended: bool


class ItemOut(BaseModel):
    id: uuid.UUID
    name: str
    original_name: str
    format: str
    width: int | None
    height: int | None
    bytes: int
    sha256: str
    project_id: uuid.UUID | None
    review_id: uuid.UUID | None
    path: str
    approval_status: str | None  # frozen at send; computed live before that
    # Only of sent files that can be compared; computed live.
    state: Literal["current", "changed", "replaced"] | None
    changes: list[ContentChange]
    intended: bool
    materials: list[Material] | None  # null: an uploaded file, nothing was recorded
    renews_id: uuid.UUID | None  # the file of the earlier version it takes the place of
    carried: bool  # with the same bytes
    remakable: bool
    has_preview: bool
    licences: list[LicenceFinding]


class EventOut(FromRow):
    kind: str
    link_id: uuid.UUID | None
    user_id: uuid.UUID | None
    actor_name: str
    actor_email: str
    item_id: uuid.UUID | None
    created_at: datetime


class DeliveryOut(FromRow):
    id: uuid.UUID
    workspace_id: uuid.UUID
    job_id: uuid.UUID | None
    title: str
    message: str
    status: Literal["draft", "ready", "sent"]
    naming_pattern: str
    folder_pattern: str
    sent_at: datetime | None
    override_reason: str
    created_by: uuid.UUID
    created_at: datetime
    replaces_id: uuid.UUID | None


class MissingFile(BaseModel):
    item_id: uuid.UUID
    name: str
    path: str


class DeliveryDetail(DeliveryOut):
    missing: list[MissingFile]  # to be made again before it can be sent
    items: list[ItemOut]
    events: list[EventOut]
    archive_ready: bool
    manifest: dict[str, Any] | None
    replaced_by: NewerVersion | None


class DeliveryPage(BaseModel):
    items: list[DeliveryOut]
    next_cursor: str | None = None


class Recipient(BaseModel):
    name: str = Field(default="", max_length=200)
    email: EmailStr


class SendIn(BaseModel):
    recipients: list[Recipient] = Field(default_factory=list, max_length=20)
    override_reason: str = Field(default="", max_length=1000)
    link_expires_in_days: int = Field(default=30, ge=1, le=365)
    old_links: bool = True  # links to the version this one replaces open it too


class SentOut(DeliveryOut):
    links: list[IssuedLink]

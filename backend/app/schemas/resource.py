"""Project assets and the resource library."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator

from app.schemas.org import FromRow, Name, Patch

RuneKind = Literal["template", "part", "kit"]
ResourceKind = Literal[
    "image", "vector", "font", "document", "other",
    "video", "audio", "model", "light", "look", "template", "part", "kit",
]  # fmt: skip
Tag = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=50)
]


def check_source_url(value: str | None) -> str | None:
    if value and not value.lower().startswith(("http://", "https://")):
        raise ValueError("source_url must be an http(s) address")
    return value


class AssetOut(BaseModel):
    sha256: str
    mime: str
    bytes: int
    width: int | None
    height: int | None
    key: str


class ResourceMeta(BaseModel):
    """The non-file fields of the multipart upload. `tags` is comma-separated."""

    name: str = Field(default="", max_length=200)
    workspace_id: uuid.UUID | None = None
    folder_id: uuid.UUID | None = None
    tags: list[Tag] = Field(default_factory=list, max_length=30)
    description: str = Field(default="", max_length=5000)
    license: str = Field(default="", max_length=200)
    source_url: str = Field(default="", max_length=2000)
    kind: RuneKind | None = None  # what a .rune file is
    seconds: float | None = Field(default=None, gt=0, le=86_400)

    _url = field_validator("source_url")(check_source_url)

    @field_validator("tags", mode="before")
    @classmethod
    def _split(cls, value):
        if isinstance(value, str):
            return [t for t in value.split(",") if t.strip()]
        return value


class ResourceFromUpload(ResourceMeta):
    """`tags` may also be a list here."""

    upload_id: uuid.UUID


class ResourceUpdate(Patch):
    _nullable: tuple[str, ...] = ("workspace_id", "folder_id")

    name: Name | None = None
    workspace_id: uuid.UUID | None = None
    folder_id: uuid.UUID | None = None
    tags: list[Tag] | None = Field(default=None, max_length=30)
    description: str | None = Field(default=None, max_length=5000)
    license: str | None = Field(default=None, max_length=200)
    source_url: str | None = Field(default=None, max_length=2000)

    _url = field_validator("source_url")(check_source_url)


class CollectionRef(BaseModel):
    id: uuid.UUID
    name: str


class ResourceOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID | None
    folder_id: uuid.UUID | None
    name: str
    kind: ResourceKind
    tags: list[str]
    description: str
    license: str
    source_url: str
    owner_id: uuid.UUID | None
    sha256: str
    mime: str
    bytes: int
    width: int | None
    height: int | None
    seconds: float | None
    has_thumbnail: bool
    created_at: datetime
    updated_at: datetime
    collections: list[CollectionRef] = Field(default_factory=list)  # only ones you can see


class ResourceCreated(ResourceOut):
    duplicate_of: list[uuid.UUID]


class ResourcePage(BaseModel):
    items: list[ResourceOut]
    next_cursor: str | None = None


class DuplicateGroup(BaseModel):
    sha256: str
    items: list[ResourceOut]


class SignedUrl(BaseModel):
    url: str  # absolute, or a path on the API origin
    expires_in: int


class UsageOut(FromRow):
    id: uuid.UUID
    name: str
    workspace_id: uuid.UUID
    updated_at: datetime


class FolderCreate(BaseModel):
    name: Name
    workspace_id: uuid.UUID | None = None
    parent_id: uuid.UUID | None = None


class FolderUpdate(Patch):
    _nullable: tuple[str, ...] = ("parent_id",)

    name: Name | None = None
    parent_id: uuid.UUID | None = None


class FolderOut(FromRow):
    id: uuid.UUID
    workspace_id: uuid.UUID | None
    parent_id: uuid.UUID | None
    name: str
    created_at: datetime


class CollectionCreate(BaseModel):
    name: Name
    description: str = Field(default="", max_length=5000)
    workspace_id: uuid.UUID | None = None


class CollectionUpdate(Patch):
    name: Name | None = None
    description: str | None = Field(default=None, max_length=5000)


class CollectionOut(FromRow):
    id: uuid.UUID
    workspace_id: uuid.UUID | None
    name: str
    description: str
    created_at: datetime

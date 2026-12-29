"""Organisations, people, clients and workspaces."""

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator

Role = Literal["owner", "admin", "manager", "creator", "viewer", "guest"]
Level = Literal["view", "comment", "edit"]
OrgKind = Literal["business", "agency", "department"]
MemberStatus = Literal["active", "suspended"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
ShortName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class Patch(BaseModel):
    """PATCH body: omitted fields are unchanged, and only `_nullable` ones accept null."""

    model_config = ConfigDict(extra="forbid")
    _nullable: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _no_nulls(self):
        for name in self.model_fields_set:
            if getattr(self, name) is None and name not in type(self)._nullable.default:  # type: ignore[attr-defined]
                raise ValueError(f"{name} must not be null")
        return self

    def changes(self) -> dict[str, Any]:
        return self.model_dump(exclude_unset=True)


class FromRow(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class OrgProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    website: str = Field(default="", max_length=300)
    industry: str = Field(default="", max_length=120)
    description: str = Field(default="", max_length=2000)
    contact_email: str = Field(default="", max_length=320)
    # Both are shown to clients on the pages behind share links.
    privacy_url: str = Field(default="", max_length=500, pattern=r"^(https://[^\s\"'<>]+)?$")
    timezone: str = Field(default="", max_length=64)


class OrgCreate(BaseModel):
    name: Name
    kind: OrgKind = "business"
    profile: OrgProfile = Field(default_factory=OrgProfile)


class OrgUpdate(Patch):
    name: Name | None = None
    kind: OrgKind | None = None
    profile: OrgProfile | None = None


class OrgOut(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    kind: str
    profile: dict[str, Any]
    created_at: datetime
    role: Role


class MemberOut(FromRow):
    user_id: uuid.UUID
    email: str
    display_name: str
    role: Role
    status: MemberStatus
    created_at: datetime


class MemberUpdate(Patch):
    role: Role | None = None
    status: MemberStatus | None = None


class InvitationCreate(BaseModel):
    email: EmailStr
    role: Role = "creator"
    workspace_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    workspace_level: Level = "view"


class InvitationOut(BaseModel):
    id: uuid.UUID
    email: str
    role: Role
    workspace_ids: list[uuid.UUID]
    workspace_level: Level
    status: Literal["pending", "accepted", "revoked", "expired"]
    expires_at: datetime
    created_at: datetime


class InvitationCreated(InvitationOut):
    email_queued: bool
    # Present only when the server has no SMTP: share it yourself. Never returned again.
    token: str | None = None


class TokenIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)


class InvitationPreview(BaseModel):
    organisation_name: str
    email: str
    role: Role
    expires_at: datetime


class InvitationAccepted(BaseModel):
    org_id: uuid.UUID
    role: Role


class TeamCreate(BaseModel):
    name: ShortName
    department: str = Field(default="", max_length=120)


class TeamUpdate(Patch):
    name: ShortName | None = None
    department: str | None = Field(default=None, max_length=120)


class TeamOut(FromRow):
    id: uuid.UUID
    name: str
    department: str
    created_at: datetime


class TeamMemberAdd(BaseModel):
    user_id: uuid.UUID


class ClientCreate(BaseModel):
    name: Name
    contact_name: str = Field(default="", max_length=200)
    contact_email: str = Field(default="", max_length=320)
    notes: str = Field(default="", max_length=10_000)


class ClientUpdate(Patch):
    name: Name | None = None
    status: Literal["active", "archived"] | None = None
    contact_name: str | None = Field(default=None, max_length=200)
    contact_email: str | None = Field(default=None, max_length=320)
    notes: str | None = Field(default=None, max_length=10_000)


class ClientOut(FromRow):
    id: uuid.UUID
    name: str
    status: str
    contact_name: str
    contact_email: str
    notes: str
    created_at: datetime
    updated_at: datetime


class WorkspaceCreate(BaseModel):
    name: Name
    client_id: uuid.UUID | None = None
    restricted: bool = False


class WorkspaceUpdate(Patch):
    name: Name | None = None
    restricted: bool | None = None
    archived: bool | None = None


class StorageUsageOut(BaseModel):
    bytes: int  # originals; thumbnails are not counted
    files: int


class ClientRef(BaseModel):
    """All that someone who is not staff may know about a client."""

    id: uuid.UUID
    name: str


class WorkspaceOut(BaseModel):
    id: uuid.UUID
    name: str
    client_id: uuid.UUID | None
    restricted: bool
    archived_at: datetime | None
    created_at: datetime
    level: Level  # the caller's effective level
    client: ClientRef | None = None


class GrantPut(BaseModel):
    level: Level


class GrantOut(FromRow):
    user_id: uuid.UUID
    level: Level
    created_at: datetime

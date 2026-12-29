import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.org import FromRow

DeletedKind = Literal["project", "resource"]


class DeletedItem(BaseModel):
    kind: DeletedKind
    id: uuid.UUID
    name: str
    workspace_id: uuid.UUID | None
    deleted_at: datetime
    erase_on: datetime | None  # null: kept until somebody erases it


class DeletedList(BaseModel):
    days: int  # how long something deleted now can be brought back; 0: for ever
    items: list[DeletedItem]


class DeletedRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: DeletedKind
    id: uuid.UUID


class DeletedOrganisation(BaseModel):
    id: uuid.UUID
    name: str
    client_links: int  # those that would work again if it were brought back
    deleted_at: datetime
    erase_on: datetime | None  # null: kept until somebody erases it


class ClientLinks(BaseModel):
    working: int


class TakeoutOut(FromRow):
    id: uuid.UUID
    status: Literal["waiting", "ready", "failed"]
    bytes: int
    created_at: datetime
    finished_at: datetime | None
    expires_at: datetime | None  # the archive is removed then

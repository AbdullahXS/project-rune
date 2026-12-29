import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class UploadBegin(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    bytes: int = Field(ge=1)
    sha256: str = Field(pattern="^[0-9a-f]{64}$")


class UploadOut(BaseModel):
    id: uuid.UUID
    part_bytes: int  # every piece has this size, except the last one
    parts: int
    received: list[int]  # numbers of the pieces that arrived, from 0
    expires_at: datetime

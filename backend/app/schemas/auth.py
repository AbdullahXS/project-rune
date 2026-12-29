import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

Client = Literal["web", "desktop"]


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    display_name: str = Field(default="", max_length=120)
    # The token of the invitation that brought this person here, where sign-ups are closed.
    invitation: str | None = Field(default=None, max_length=200)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    client: Client = "web"


class RefreshIn(BaseModel):
    refresh_token: str | None = Field(default=None, max_length=256)
    client: Client = "web"


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1,
                                                   max_length=120)]  # fmt: skip


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    display_name: str
    email_verified: bool = False


class AuthOut(BaseModel):
    """Web clients get cookies (tokens are null here); desktop clients get tokens in the body."""

    user: UserOut
    access_token: str | None = None
    refresh_token: str | None = None
    expires_in: int

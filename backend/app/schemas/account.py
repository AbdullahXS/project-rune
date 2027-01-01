"""Account security."""

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, EmailStr, Field

from app.schemas.auth import Client

NewPassword = Field(min_length=10, max_length=128)
Password = Field(min_length=1, max_length=128)


class EmailQueued(BaseModel):
    queued: bool


class Accepted(BaseModel):
    """Always the same answer, whether or not the account exists."""

    status: str = "accepted"


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    password: str = NewPassword


class ChangePasswordIn(BaseModel):
    current_password: str = Password
    new_password: str = NewPassword


class PasswordIn(BaseModel):
    password: str = Password


class SessionOut(BaseModel):
    id: uuid.UUID
    user_agent: str | None
    created_at: datetime
    last_used_at: datetime
    current: bool


class PersonalStorage(BaseModel):
    """What belongs to the person and to no organisation."""

    used: int
    max: int | None  # null: no limit


class MfaStatus(BaseModel):
    enabled: bool
    recovery_codes_left: int


class MfaSetup(BaseModel):
    secret: str
    otpauth_uri: str


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=32)


class DisableMfaIn(CodeIn):
    password: str = Password


class MfaVerifyIn(CodeIn):
    mfa_token: str = Field(min_length=20, max_length=1000)
    client: Client = "web"


class RecoveryCodes(BaseModel):
    recovery_codes: list[str]


class AccountExport(BaseModel):
    exported_at: datetime
    profile: dict[str, Any]
    organisations: list[dict[str, Any]]
    projects: list[dict[str, Any]]
    files: list[dict[str, Any]]
    sessions: list[dict[str, Any]]
    sign_ins: list[dict[str, Any]]
    notifications: list[dict[str, Any]]

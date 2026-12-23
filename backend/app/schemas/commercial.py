from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class Usage(BaseModel):
    used: int
    max: int | None  # null: no limit


class Features(BaseModel):
    api: bool
    share_branding: bool


class BillingState(BaseModel):
    configured: bool
    can_manage: bool
    purchasable: list[str]
    status: str | None
    current_period_end: datetime | None
    grace_until: datetime | None


class PlanOut(BaseModel):
    plan: str
    usage: dict[str, Usage]
    features: Features
    billing: BillingState


class CheckoutIn(BaseModel):
    plan: Literal["team", "business"]


class RedirectOut(BaseModel):
    url: str


class Step(BaseModel):
    id: str
    done: bool


class OnboardingOut(BaseModel):
    organisation: list[Step]
    you: list[Step]
    complete: bool

"""What the application needs from a payment provider."""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol


@dataclass(frozen=True)
class BillingChange:
    """One provider event, in our terms. None: the event says nothing about that field."""

    event_id: str
    created: int  # provider's clock, for ordering
    kind: str  # "checkout" | "subscription" | "payment_failed"
    org_id: uuid.UUID | None
    customer_id: str
    subscription_id: str = ""
    plan: str | None = None
    status: str | None = None
    period_end: datetime | None = None


class BillingProvider(Protocol):
    async def checkout_url(
        self,
        org_id: uuid.UUID,
        plan: str,
        email: str,
        customer_id: str,
        success_url: str,
        cancel_url: str,
    ) -> str: ...

    async def portal_url(self, customer_id: str, return_url: str) -> str: ...

    def parse_event(self, body: bytes, signature: str) -> BillingChange | None:
        """Verifies the signature. None for events that do not concern us."""
        ...

"""Stripe over its REST API. Used only when keys and prices are configured."""

import hashlib
import hmac
import json
import time
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx

from app.billing.provider import BillingChange
from app.core.config import Settings
from app.core.errors import AppError

API = "https://api.stripe.com/v1"
TOLERANCE_SECONDS = 300

# Replaced by tests with a local fake. Tests never reach Stripe.
transport: httpx.AsyncBaseTransport | None = None


def _time(value: Any) -> datetime | None:
    return datetime.fromtimestamp(value, UTC) if isinstance(value, int) else None


def _org(value: Any) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value))
    except ValueError:
        return None


class StripeBilling:
    def __init__(self, settings: Settings) -> None:
        self._key = settings.stripe_secret_key or ""
        self._webhook_secret = settings.stripe_webhook_secret or ""
        self.prices = {
            plan: price
            for plan, price in (
                ("team", settings.stripe_price_team),
                ("business", settings.stripe_price_business),
            )
            if price
        }

    async def _post(self, path: str, form: dict[str, str]) -> dict[str, Any]:
        try:
            async with httpx.AsyncClient(transport=transport, timeout=20) as client:
                reply = await client.post(f"{API}{path}", data=form, auth=(self._key, ""))
                reply.raise_for_status()
                return reply.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise AppError(502, "billing_unavailable", "The payment provider failed") from exc

    async def checkout_url(
        self,
        org_id: uuid.UUID,
        plan: str,
        email: str,
        customer_id: str,
        success_url: str,
        cancel_url: str,
    ) -> str:
        if plan not in self.prices:
            raise AppError(422, "unknown_plan", "That plan cannot be bought here")
        form = {
            "mode": "subscription",
            "line_items[0][price]": self.prices[plan],
            "line_items[0][quantity]": "1",
            "client_reference_id": str(org_id),
            "metadata[plan]": plan,
            "subscription_data[metadata][org_id]": str(org_id),
            "success_url": success_url,
            "cancel_url": cancel_url,
        }
        form |= {"customer": customer_id} if customer_id else {"customer_email": email}
        return str((await self._post("/checkout/sessions", form))["url"])

    async def portal_url(self, customer_id: str, return_url: str) -> str:
        form = {"customer": customer_id, "return_url": return_url}
        return str((await self._post("/billing_portal/sessions", form))["url"])

    def _verify(self, body: bytes, header: str) -> None:
        parts = [p.split("=", 1) for p in header.split(",") if "=" in p]
        stamp = next((v for k, v in parts if k == "t"), "")
        refused = AppError(400, "bad_signature", "The signature does not match")
        if not stamp.isdigit() or abs(time.time() - int(stamp)) > TOLERANCE_SECONDS:
            raise refused
        expected = hmac.new(
            self._webhook_secret.encode(), f"{stamp}.".encode() + body, hashlib.sha256
        ).hexdigest()
        if not any(hmac.compare_digest(expected, v) for k, v in parts if k == "v1"):
            raise refused

    def parse_event(self, body: bytes, signature: str) -> BillingChange | None:
        self._verify(body, signature)
        try:
            event = json.loads(body)
            kind, item = event["type"], event["data"]["object"]
            common = {"event_id": str(event["id"])[:100], "created": int(event["created"])}
            customer = str(item.get("customer") or "")
            metadata = item.get("metadata") or {}
            if kind == "checkout.session.completed":
                return BillingChange(
                    **common,
                    kind="checkout",
                    org_id=_org(item.get("client_reference_id")),
                    customer_id=customer,
                    subscription_id=str(item.get("subscription") or ""),
                    plan=metadata.get("plan"),
                )
            if kind == "invoice.payment_failed":
                return BillingChange(
                    **common,
                    kind="payment_failed",
                    org_id=None,
                    customer_id=customer,
                    subscription_id=str(item.get("subscription") or ""),
                )
            if not kind.startswith("customer.subscription."):
                return None
            lines = (item.get("items") or {}).get("data") or [{}]
            price = (lines[0].get("price") or {}).get("id")
            plan = next((name for name, p in self.prices.items() if p == price), None)
            deleted = kind.endswith(".deleted")
            end = item.get("ended_at") if deleted else None
            end = end or item.get("current_period_end") or lines[0].get("current_period_end")
            return BillingChange(
                **common,
                kind="subscription",
                org_id=_org(metadata.get("org_id")),
                customer_id=customer,
                subscription_id=str(item["id"]),
                plan=plan,
                status="canceled" if deleted else str(item["status"]),
                period_end=_time(end),
            )
        except (KeyError, TypeError, ValueError, AttributeError) as exc:
            raise AppError(400, "bad_event", "The event could not be read") from exc

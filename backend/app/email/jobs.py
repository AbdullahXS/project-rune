"""Queued email. Payloads hold one-time links, so they are encrypted while they wait."""

import json
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.crypto import decrypt, encrypt
from app.email.adapter import Mail, get_sender
from app.services import queue

SEND = "email.send"


async def queue_email(
    session: AsyncSession, settings: Settings, to: str, subject: str, text: str
) -> bool:
    """Returns False (and queues nothing) when email cannot be delivered in this setup."""
    if not settings.can_send_email:
        return False
    body = json.dumps({"to": to, "subject": subject, "text": text})
    await queue.enqueue(session, SEND, {"enc": encrypt(settings, "mail", body)})
    return True


def app_link(settings: Settings, route: str, token: str) -> str:
    # Hash router: the token stays in the fragment and never reaches a server log.
    return f"{settings.public_app_url.rstrip('/')}/#/{route}?token={token}"


@queue.handler(SEND)
async def send_email(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    sender = get_sender(ctx.settings)
    if sender is None:
        raise RuntimeError("email is not configured")
    data = json.loads(decrypt(ctx.settings, "mail", payload["enc"]))
    await sender.send(Mail(data["to"], data["subject"], data["text"], str(ctx.job_id)))

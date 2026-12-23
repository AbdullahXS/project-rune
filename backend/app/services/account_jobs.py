"""Queued account work."""

from datetime import UTC, datetime, timedelta
from typing import Any

from app.core import security
from app.core.crypto import decrypt
from app.email.adapter import Mail, get_sender
from app.email.jobs import app_link
from app.models import EmailToken
from app.repositories import account as account_repo
from app.repositories import base as repo
from app.repositories import users as user_repo
from app.services import queue

PASSWORD_RESET = "account.password_reset"  # noqa: S105  (job kind)
RESET_TTL = timedelta(hours=1)


@queue.handler(PASSWORD_RESET)
async def password_reset(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    """A retry issues a fresh link and retires the earlier one, so repeating is harmless."""
    email = decrypt(ctx.settings, "mail", payload["email"])
    async with ctx.session_factory() as session, session.begin():
        user = await user_repo.get_by_email(session, email)
        if user is None or user.deleted_at is not None:
            return
        sender = get_sender(ctx.settings)
        if sender is None:
            raise RuntimeError("email is not configured")
        now = datetime.now(UTC)
        token = security.new_url_token()
        await account_repo.spend_email_tokens(session, user.id, "reset", now)
        await repo.add(
            session,
            EmailToken(
                user_id=user.id,
                kind="reset",
                token_hash=security.hash_token(token),
                expires_at=now + RESET_TTL,
            ),
        )
        link = app_link(ctx.settings, "reset-password", token)
        await sender.send(
            Mail(
                user.email,
                "Reset your Rune password",
                f"Choose a new password (expires in 1 hour):\n\n{link}\n\n"
                "If you did not ask for this, ignore this message.\n",
                str(ctx.job_id),
            )
        )

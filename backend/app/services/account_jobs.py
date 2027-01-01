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
GUESSED_AT = "account.guessed_at"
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


@queue.handler(GUESSED_AT)
async def guessed_at(ctx: queue.JobContext, payload: dict[str, Any]) -> None:
    """Only to a confirmed address: another one may belong to somebody who has no account here."""
    email = decrypt(ctx.settings, "mail", payload["email"])
    async with ctx.session_factory() as session:
        user = await user_repo.get_by_email(session, email)
    if user is None or user.deleted_at is not None or user.email_verified_at is None:
        return
    sender = get_sender(ctx.settings)
    if sender is None:
        raise RuntimeError("email is not configured")
    await sender.send(
        Mail(
            user.email,
            "Somebody is trying to open your Rune account",
            "Somebody tried to sign in to your account many times with a wrong password, from "
            "places where you have not used it before. They did not get in, and Rune slows them "
            "down.\n\n"
            "If your password is short or you use it elsewhere, choose a new one in Rune under "
            "Account. Two-step sign-in protects you even if somebody finds it out.\n\n"
            'If this was you, choose "Forgot password" to get in at once.\n\n'
            "You get this message once a week at most.\n",
            str(ctx.job_id),
        )
    )

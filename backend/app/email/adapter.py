import asyncio
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from pathlib import Path
from typing import Protocol

from app.core.config import Settings


@dataclass(frozen=True)
class Mail:
    to: str
    subject: str
    text: str
    message_id: str  # stable per queued job, so a retry is recognisable


class Sender(Protocol):
    async def send(self, mail: Mail) -> None: ...


def _build(mail: Mail, sender: str) -> EmailMessage:
    message = EmailMessage()
    message["From"] = sender
    message["To"] = mail.to
    message["Subject"] = mail.subject
    message["Message-ID"] = f"<{mail.message_id}@rune>"
    message.set_content(mail.text)
    return message


class SmtpSender:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _send(self, mail: Mail) -> None:
        s = self.settings
        with smtplib.SMTP(s.smtp_host or "", s.smtp_port, timeout=30) as smtp:
            if s.smtp_starttls:
                smtp.starttls(context=ssl.create_default_context())
            if s.smtp_username:
                smtp.login(s.smtp_username, s.smtp_password or "")
            smtp.send_message(_build(mail, s.smtp_from or ""))

    async def send(self, mail: Mail) -> None:
        await asyncio.to_thread(self._send, mail)


class OutboxSender:
    """Development only: writes .eml files so links can be followed without a mail server."""

    def __init__(self, directory: Path) -> None:
        self.directory = directory

    def _write(self, mail: Mail) -> None:
        self.directory.mkdir(parents=True, exist_ok=True)
        data = bytes(_build(mail, "rune@localhost"))
        (self.directory / f"{mail.message_id}.eml").write_bytes(data)

    async def send(self, mail: Mail) -> None:
        await asyncio.to_thread(self._write, mail)


def get_sender(settings: Settings) -> Sender | None:
    if settings.email_configured:
        return SmtpSender(settings)
    if settings.can_send_email:
        return OutboxSender(settings.var_dir / "outbox")
    return None

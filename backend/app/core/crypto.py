"""Encryption at rest for small secrets, with a key derived from a setting."""

import base64
import hashlib
import hmac

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import Settings


def derive_key(settings: Settings, purpose: str) -> bytes:
    """32 bytes, separated by purpose so one key is never used for two things."""
    material = settings.secret_key_material.encode()
    return hmac.new(material, f"rune:{purpose}".encode(), hashlib.sha256).digest()


def _fernet(settings: Settings, purpose: str) -> Fernet:
    return Fernet(base64.urlsafe_b64encode(derive_key(settings, purpose)))


def encrypt(settings: Settings, purpose: str, value: str) -> str:
    return _fernet(settings, purpose).encrypt(value.encode()).decode()


def decrypt(settings: Settings, purpose: str, value: str) -> str:
    try:
        return _fernet(settings, purpose).decrypt(value.encode()).decode()
    except InvalidToken as exc:
        raise ValueError("cannot decrypt: was ENCRYPTION_KEY / JWT_SECRET changed?") from exc

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_short_secret_rejected():
    with pytest.raises(ValidationError):
        Settings(app_env="prod", jwt_secret="short", _env_file=None)


def test_prod_requires_secret(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    with pytest.raises(ValidationError):
        Settings(app_env="prod", _env_file=None)


def test_defaults():
    s = Settings(app_env="prod", jwt_secret="a" * 32, _env_file=None)
    assert s.cookie_secure is True
    assert s.access_token_ttl_minutes == 15 and s.refresh_token_ttl_days == 30
    assert s.cors_origins == [
        "http://localhost:5173",
        "http://tauri.localhost",
        "tauri://localhost",
    ]
    assert s.max_document_bytes == 5 * 1024 * 1024


def test_dev_cookie_not_secure_and_ephemeral_secret():
    s = Settings(app_env="dev", _env_file=None)
    assert s.cookie_secure is False and len(s.jwt_secret) >= 32


def test_wildcard_cors_rejected_in_prod():
    with pytest.raises(ValidationError):
        Settings(app_env="prod", jwt_secret="a" * 32, cors_origins=["*"], _env_file=None)

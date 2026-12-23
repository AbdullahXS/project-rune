"""Application settings (pydantic-settings). All secrets come from the environment."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_JWT_SECRET_LENGTH = 32
_BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["dev", "test", "prod"] = "dev"
    database_url: str = "postgresql+asyncpg://rune:rune@localhost:5432/rune"
    jwt_secret: str = Field(default="", repr=False)
    access_token_ttl_minutes: int = Field(default=15, ge=1)
    refresh_token_ttl_days: int = Field(default=30, ge=1)
    # The studio dev server and the Windows app.
    cors_origins: list[str] = ["http://localhost:5173", "http://tauri.localhost"]
    cookie_secure: bool | None = None  # None -> true unless APP_ENV=dev
    max_document_bytes: int = Field(default=5 * 1024 * 1024, ge=1024)
    rate_limit_enabled: bool = True
    # "postgres" shares counts between API processes; unset means postgres in prod only.
    rate_limit_backend: Literal["memory", "postgres"] | None = None
    rate_limit_api_key_per_minute: int = Field(default=300, ge=1)
    # All /v1 calls from one address, checked before credentials are looked up.
    rate_limit_v1_per_address_per_minute: int = Field(default=1200, ge=1)
    rate_limit_default_per_minute: int = Field(default=120, ge=1)
    rate_limit_auth_per_minute: int = Field(default=10, ge=1)

    # Key material for secrets encrypted at rest (TOTP seeds, queued email). Falls back to
    # JWT_SECRET; set it separately so rotating JWT_SECRET does not invalidate MFA.
    encryption_key: str | None = Field(default=None, repr=False)
    public_app_url: str = "http://localhost:5173"
    public_api_url: str = "http://localhost:8000"  # where providers send people back
    var_dir: Path = _BACKEND_DIR / "var"
    run_worker: bool = False

    # Storage: local disk by default, S3-compatible (including R2) when selected.
    storage_backend: Literal["local", "s3"] = "local"
    storage_dir: Path | None = None  # None -> <var_dir>/storage
    s3_bucket: str | None = None
    s3_endpoint_url: str | None = None
    s3_region: str | None = None
    s3_access_key_id: str | None = Field(default=None, repr=False)
    s3_secret_access_key: str | None = Field(default=None, repr=False)
    max_upload_bytes: int = Field(default=25 * 1024 * 1024, ge=1024)
    signed_url_ttl_seconds: int = Field(default=300, ge=10, le=86400)

    # Email: SMTP when SMTP_HOST is set.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = Field(default=None, repr=False)
    smtp_from: str | None = None
    smtp_starttls: bool = True

    # Unreferenced files are removed this long after they were last used.
    blob_gc_enabled: bool = True
    blob_gc_grace_hours: int = Field(default=72, ge=24)
    # Commercial: what an organisation without a subscription gets.
    default_plan: Literal["unlimited", "free", "team", "business"] = "unlimited"
    # Payments: active only when the keys and at least one price are set.
    stripe_secret_key: str | None = Field(default=None, repr=False)
    stripe_webhook_secret: str | None = Field(default=None, repr=False)
    stripe_price_team: str | None = None
    stripe_price_business: str | None = None
    # The Windows app's own service has one account: only who holds its password can make it.
    owner_password: str | None = Field(default=None, repr=False)
    # GET /metrics answers only when this is set.
    metrics_token: str | None = Field(default=None, repr=False, min_length=16)
    # Comma-separated extension identifiers switched off for everyone (kill switch).
    disabled_extensions: str = ""
    invitation_ttl_days: int = Field(default=7, ge=1, le=60)

    @model_validator(mode="after")
    def _validate(self) -> "Settings":
        if len(self.jwt_secret) < MIN_JWT_SECRET_LENGTH:
            if self.app_env == "dev" and not self.jwt_secret:
                # Dev convenience only: an ephemeral per-process secret (tokens die on restart).
                import secrets

                self.jwt_secret = secrets.token_urlsafe(48)
            else:
                msg = f"JWT_SECRET is required and must be at least {MIN_JWT_SECRET_LENGTH} chars"
                raise ValueError(msg)
        if self.cookie_secure is None:
            self.cookie_secure = self.app_env != "dev"
        if self.app_env == "prod" and "*" in self.cors_origins:
            msg = "CORS_ORIGINS must not contain '*' in prod (credentials are used)"
            raise ValueError(msg)
        if self.storage_backend == "s3" and not self.s3_bucket:
            raise ValueError("S3_BUCKET is required when STORAGE_BACKEND=s3")
        if self.smtp_host and not self.smtp_from:
            raise ValueError("SMTP_FROM is required when SMTP_HOST is set")
        return self

    @property
    def shared_rate_limits(self) -> bool:
        return (
            self.rate_limit_backend or ("postgres" if self.app_env == "prod" else "memory")
        ) == ("postgres")

    @property
    def billing_configured(self) -> bool:
        keys = self.stripe_secret_key and self.stripe_webhook_secret
        return bool(keys and (self.stripe_price_team or self.stripe_price_business))

    @property
    def email_configured(self) -> bool:
        return bool(self.smtp_host)

    @property
    def can_send_email(self) -> bool:
        """SMTP, or (outside prod) the local outbox directory."""
        return self.email_configured or self.app_env != "prod"

    @property
    def secret_key_material(self) -> str:
        return self.encryption_key or self.jwt_secret

    @property
    def access_ttl_seconds(self) -> int:
        return self.access_token_ttl_minutes * 60

    @property
    def refresh_ttl_seconds(self) -> int:
        return self.refresh_token_ttl_days * 86400


@lru_cache
def get_settings() -> Settings:
    return Settings()

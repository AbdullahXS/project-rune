"""Application settings (pydantic-settings). All secrets come from the environment."""

import os
import re
from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_JWT_SECRET_LENGTH = 32
_BACKEND_DIR = Path(__file__).resolve().parents[2]


WEB_ADDRESS = re.compile(r"https?://[^\s\"'<>]+")
EMAIL = re.compile(r"[^\s@<>:/]+@[^\s@<>:/]+")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,  # a refused start is logged, and the input holds the secrets
    )

    app_env: Literal["dev", "test", "prod"] = "dev"
    database_url: str = "postgresql+asyncpg://rune:rune@localhost:5432/rune"
    jwt_secret: str = Field(default="", repr=False)
    access_token_ttl_minutes: int = Field(default=15, ge=1)
    refresh_token_ttl_days: int = Field(default=30, ge=1)
    # The studio dev server, the app on Windows and Android, and the app on macOS and iOS.
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://tauri.localhost",
        "tauri://localhost",
    ]
    cookie_secure: bool | None = None  # None -> true unless APP_ENV=dev
    max_document_bytes: int = Field(default=5 * 1024 * 1024, ge=1024)
    rate_limit_enabled: bool = True
    # "postgres" shares counts between API processes; unset means postgres in prod only.
    rate_limit_backend: Literal["memory", "postgres"] | None = None
    rate_limit_api_key_per_minute: int = Field(default=300, ge=1)
    # All /v1 calls from one address, checked before credentials are looked up.
    rate_limit_v1_per_address_per_minute: int = Field(default=1200, ge=1)
    rate_limit_default_per_minute: int = Field(default=120, ge=1)
    # Per signed-in person, for projects alone: people who edit together save and fetch often.
    rate_limit_projects_per_minute: int = Field(default=600, ge=1)
    rate_limit_auth_per_minute: int = Field(default=10, ge=1)

    # Sources of pictures and materials the relay passes on: "all", or some of
    # nasa, cleveland, ambientcg, polyhaven; empty switches it off.
    relay_sources: str = "all"
    rate_limit_play_per_minute: int = Field(default=600, ge=1)
    rate_limit_relay_per_minute: int = Field(default=240, ge=1)

    # Key material for secrets encrypted at rest (TOTP seeds, queued email). Falls back to
    # JWT_SECRET; set it separately so rotating JWT_SECRET does not invalidate MFA.
    encryption_key: str | None = Field(default=None, repr=False)
    public_app_url: str = "http://localhost:5173"
    public_api_url: str = "http://localhost:8000"  # where providers send people back
    var_dir: Path = _BACKEND_DIR / "var"
    # Publishing (ADR-0029): the origin of the publishing server. Unset means "not set up".
    publish_url: str | None = None
    # Where this server reaches it to see whether it is up, when that is not publish_url.
    publish_check_url: str | None = None
    publish_max_bytes: int = Field(default=50 * 1024 * 1024, ge=1024)
    publish_max_files: int = Field(default=600, ge=1)
    publish_versions_kept: int = Field(default=10, ge=2)
    # A form sent sooner than this after its page was served is taken for a program.
    publish_form_min_seconds: int = Field(default=3, ge=0, le=60)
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
    # Films, print files and other large files of an organisation arrive in pieces.
    max_large_upload_bytes: int = Field(default=2 * 1024**3, ge=1024)
    # What one personal account may keep: files, projects and their versions. Unset: no limit.
    # Organisations have the limit of their plan instead.
    personal_storage_bytes: int | None = Field(default=None, ge=1024 * 1024)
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
    # Deleted projects, library items and organisations can be brought back for this long, then
    # they are erased for good. 0: nothing is ever erased by itself.
    deleted_keep_days: int = Field(default=30, ge=0)
    # Commercial: what an organisation without a subscription gets.
    default_plan: Literal["unlimited", "free", "team", "business"] = "unlimited"
    # Payments: active only when the keys and at least one price are set.
    stripe_secret_key: str | None = Field(default=None, repr=False)
    stripe_webhook_secret: str | None = Field(default=None, repr=False)
    stripe_price_team: str | None = None
    stripe_price_business: str | None = None
    # The Windows app's own service has one account: only who holds its password can make it.
    owner_password: str | None = Field(default=None, repr=False)
    # Who may make an account: everybody, only invited people, or invited people and everybody
    # with an address of these comma-separated domains (which then has to be confirmed).
    sign_ups: Literal["open", "invited", "domains"] = "open"
    sign_up_domains: str = ""
    # Of whoever runs this server: shown when an account is made, in About and on client pages.
    privacy_url: str = Field(default="", max_length=500)
    terms_url: str = Field(default="", max_length=500)
    contact: str = Field(default="", max_length=500)  # an address of a page, or of a mailbox
    security_log_days: int = Field(default=365, ge=30)
    # GET /metrics answers only when this is set.
    metrics_token: str | None = Field(default=None, repr=False, min_length=16)
    # Where errors of the program are reported (https://key@host/project). Empty: nowhere.
    error_report_dsn: str | None = Field(default=None, repr=False)
    # Notices to browsers while Rune is closed: off unless a key is set. A new one comes from
    # `python -m app.core.push_crypto`. The subject is who a push service may write to about them.
    vapid_private_key: str | None = Field(default=None, repr=False)
    vapid_subject: str = ""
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
        if self.sign_ups == "domains" and not (self.sign_up_domain_set and self.can_send_email):
            raise ValueError("SIGN_UPS=domains needs SIGN_UP_DOMAINS and a way to send email")
        if self.publish_url:
            self._check_publish_url()
        if self.vapid_private_key:
            self._check_push()
        for name in ("privacy_url", "terms_url", "contact"):
            value = getattr(self, name)
            mailbox = name == "contact" and EMAIL.fullmatch(value)
            if value and not mailbox and not WEB_ADDRESS.fullmatch(value):
                raise ValueError(f"{name.upper()} must be an address that begins with https://")
        return self

    def _check_push(self) -> None:
        from app.core.push_crypto import private_key

        try:
            private_key(self.vapid_private_key or "")
        except ValueError:
            # Not chained: the message above it could quote the key.
            raise ValueError(
                "VAPID_PRIVATE_KEY must be a key from `python -m app.core.push_crypto`"
            ) from None
        if not re.fullmatch(r"mailto:[^\s@]+@[^\s@]+|https://\S+", self.push_subject):
            raise ValueError("VAPID_SUBJECT must be mailto:somebody@example.com or https://...")

    @property
    def push_subject(self) -> str:
        if self.vapid_subject:
            return self.vapid_subject
        return f"mailto:{self.contact}" if EMAIL.fullmatch(self.contact) else self.public_app_url

    @property
    def sign_up_domain_set(self) -> set[str]:
        found = {d.strip().lower().lstrip("@") for d in self.sign_up_domains.split(",")}
        return found - {""}

    def _check_publish_url(self) -> None:
        url = urlsplit(self.publish_url or "")
        if url.scheme not in ("http", "https") or not url.hostname or url.path.strip("/"):
            raise ValueError("PUBLISH_URL must be an origin such as https://sites.example")
        if self.app_env == "prod" and url.scheme != "https":
            raise ValueError("PUBLISH_URL must use https in prod")
        # Cookies ignore ports, so a different port on the same host would not separate them.
        others = [self.public_app_url, self.public_api_url, *self.cors_origins]
        if url.hostname in {urlsplit(o).hostname for o in others}:
            raise ValueError("PUBLISH_URL needs a host name of its own, not Studio's or the API's")

    @property
    def publish_origin(self) -> str | None:
        if not self.publish_url:
            return None
        return f"{urlsplit(self.publish_url).scheme}://{self.publish_host}"

    @property
    def publish_host(self) -> str | None:
        """The Host header of a request for a published page."""
        if not self.publish_url:
            return None
        url = urlsplit(self.publish_url)
        default = {"http": 80, "https": 443}.get(url.scheme)
        port = "" if url.port in (None, default) else f":{url.port}"
        return f"{url.hostname}{port}"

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


def _from_files() -> dict[str, str]:
    """Settings from SECRETS_DIR, one file each, named like the setting (`app/db_roles.py` writes
    them). They come before the environment."""
    folder = os.environ.get("SECRETS_DIR")
    if not folder:
        return {}
    files = (f for f in Path(folder).iterdir() if f.name in Settings.model_fields)
    return {f.name: f.read_text("utf-8").strip() for f in files}


@lru_cache
def get_settings() -> Settings:
    return Settings(**_from_files())

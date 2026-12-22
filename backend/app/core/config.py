"""Application settings (pydantic-settings). All secrets come from the environment."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_JWT_SECRET_LENGTH = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["dev", "test", "prod"] = "dev"
    database_url: str = "postgresql+asyncpg://rune:rune@localhost:5432/rune"
    jwt_secret: str = Field(default="", repr=False)
    access_token_ttl_minutes: int = Field(default=15, ge=1)
    refresh_token_ttl_days: int = Field(default=30, ge=1)
    cors_origins: list[str] = ["http://localhost:5173"]
    cookie_secure: bool | None = None  # None -> true unless APP_ENV=dev
    max_document_bytes: int = Field(default=5 * 1024 * 1024, ge=1024)
    rate_limit_enabled: bool = True
    rate_limit_default_per_minute: int = Field(default=120, ge=1)
    rate_limit_auth_per_minute: int = Field(default=10, ge=1)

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
        return self

    @property
    def access_ttl_seconds(self) -> int:
        return self.access_token_ttl_minutes * 60

    @property
    def refresh_ttl_seconds(self) -> int:
        return self.refresh_token_ttl_days * 86400


@lru_cache
def get_settings() -> Settings:
    return Settings()

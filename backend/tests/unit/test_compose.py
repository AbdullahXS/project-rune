"""What each service of the delivered setup is given (ADR-0055). The file is read here, not run."""

import re
from pathlib import Path

import yaml

from app.core.config import Settings, get_settings

ROOT = Path(__file__).resolve().parents[3]
COMPOSE = yaml.safe_load((ROOT / "infrastructure/compose.yml").read_text("utf-8"))["services"]
SECRETS = re.compile(r"JWT|ENCRYPTION|POSTGRES|DATABASE_URL|SMTP|STRIPE|METRICS")


def given(name: str) -> dict:
    return COMPOSE[name].get("environment", {})


def test_the_publishing_server_gets_no_key_of_the_api():
    publish = COMPOSE["publish"]
    assert "env_file" not in publish, "that would hand over every setting"
    assert [k for k in given("publish") if SECRETS.search(k)] == []
    assert not any("POSTGRES" in str(v) for v in given("publish").values())
    # It reads files and changes none, and it sees nothing of how the API signs in.
    assert sorted(publish["volumes"]) == ["files:/data:ro", "publish-access:/secrets/publish:ro"]


def test_only_the_migration_and_the_backup_are_the_owner_of_the_database():
    owners = {n for n in COMPOSE if "POSTGRES_PASSWORD:?" in str(given(n)) and n != "db"}
    assert owners == {"migrate", "backup"}
    for name in ("api", "worker"):
        assert "DATABASE_URL" not in given(name)
        assert given(name)["POSTGRES_PASSWORD"] == "", "it stands in .env"
        assert not any("publish-access" in v for v in COMPOSE[name]["volumes"])


def test_each_server_waits_for_its_role():
    assert "alembic upgrade head && python -m app.db_roles" in COMPOSE["migrate"]["command"][-1]
    for name in ("api", "worker", "publish"):
        waits = COMPOSE[name]["depends_on"]["migrate"]
        assert waits == {"condition": "service_completed_successfully"}


def test_every_setting_of_the_publishing_server_exists():
    known = {f.upper() for f in Settings.model_fields} | {"SECRETS_DIR"}
    assert set(given("publish")) <= known


def test_what_migrate_wrote_comes_before_the_environment(tmp_path, monkeypatch):
    (tmp_path / "database_url").write_text("postgresql+asyncpg://rune_publish:a@db/rune\n")
    (tmp_path / "jwt_secret").write_text("s" * 48)
    (tmp_path / "something-else").write_text("x")
    monkeypatch.setenv("SECRETS_DIR", str(tmp_path))
    monkeypatch.setenv("DATABASE_URL", "postgresql+asyncpg://rune:owner@db/rune")
    monkeypatch.setenv("APP_ENV", "prod")
    get_settings.cache_clear()
    try:
        settings = get_settings()
    finally:
        get_settings.cache_clear()
    assert settings.database_url == "postgresql+asyncpg://rune_publish:a@db/rune"
    assert settings.jwt_secret == "s" * 48 and settings.app_env == "prod"

import pytest

from app.core.config import Settings
from app.core.rate_limit import SlidingWindowLimiter  # noqa: F401

TEST_SECRET = "test-secret-" + "x" * 40


@pytest.fixture
def settings() -> Settings:
    return Settings(
        app_env="test",
        jwt_secret=TEST_SECRET,
        cookie_secure=False,
        rate_limit_auth_per_minute=1000,
        rate_limit_default_per_minute=100000,
        rate_limit_projects_per_minute=100000,
        database_url="postgresql+asyncpg://nobody:nobody@127.0.0.1:1/none",
        _env_file=None,
    )

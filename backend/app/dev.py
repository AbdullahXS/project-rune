"""One-command local dev server: `uv run python -m app.dev`.

Uses DATABASE_URL if set, else an embedded Postgres (pgserver) persisted in backend/.devdb/.
JWT_SECRET comes from the environment or a generated file in backend/.devdb/ (never printed).
"""

import contextlib
import os
import re
import secrets
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
DEVDB_DIR = BACKEND_DIR / ".devdb"
HOST, PORT = "127.0.0.1", 8000


def _asyncpg_url(url: str) -> str:
    return re.sub(r"^postgres(ql)?(\+\w+)?://", "postgresql+asyncpg://", url)


def _jwt_secret() -> str:
    path = DEVDB_DIR / "jwt_secret"
    if path.is_file():
        existing = path.read_text(encoding="utf-8").strip()
        if len(existing) >= 48:
            return existing
    DEVDB_DIR.mkdir(parents=True, exist_ok=True)
    secret = secrets.token_urlsafe(48)
    path.write_text(secret, encoding="utf-8")
    return secret


def _migrate(url: str) -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(cfg, "head")


def main() -> int:
    if os.environ.get("APP_ENV", "").lower() == "prod":
        print("app.dev refuses to run with APP_ENV=prod", file=sys.stderr)
        return 1
    os.chdir(BACKEND_DIR)
    os.environ.setdefault("APP_ENV", "dev")
    if not os.environ.get("JWT_SECRET"):
        os.environ["JWT_SECRET"] = _jwt_secret()

    server = None
    if os.environ.get("DATABASE_URL"):
        url = _asyncpg_url(os.environ["DATABASE_URL"])
        print("Using DATABASE_URL from the environment")
    else:
        import pgserver

        DEVDB_DIR.mkdir(parents=True, exist_ok=True)
        server = pgserver.get_server(DEVDB_DIR / "pgdata", cleanup_mode="stop")
        url = _asyncpg_url(server.get_uri())
        print(f"Embedded Postgres data dir: {DEVDB_DIR / 'pgdata'}")
    os.environ["DATABASE_URL"] = url  # inherited by the reload worker process

    _migrate(url)

    import uvicorn

    with contextlib.suppress(KeyboardInterrupt):
        uvicorn.run(
            "app.main:app_from_env",
            factory=True,
            host=HOST,
            port=PORT,
            reload=True,
            reload_dirs=[str(BACKEND_DIR / "app")],
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

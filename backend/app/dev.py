"""One-command local dev server: `uv run python -m app.dev`.

Uses DATABASE_URL if set, else an embedded Postgres (pgserver) persisted in backend/.devdb/.
JWT_SECRET comes from the environment or a generated file in backend/.devdb/ (never printed).
"""

import contextlib
import os
import sys

from app.embedded import BACKEND_DIR, asyncpg_url, jwt_secret, migrate, recover_if_unclean

DEVDB_DIR = BACKEND_DIR / ".devdb"
HOST, PORT = "127.0.0.1", 8000


def main() -> int:
    if os.environ.get("APP_ENV", "").lower() == "prod":
        print("app.dev refuses to run with APP_ENV=prod", file=sys.stderr)
        return 1
    os.chdir(BACKEND_DIR)
    os.environ.setdefault("APP_ENV", "dev")
    os.environ.setdefault("RUN_WORKER", "true")
    if not os.environ.get("JWT_SECRET"):
        os.environ["JWT_SECRET"] = jwt_secret(DEVDB_DIR)

    server = None
    if os.environ.get("DATABASE_URL"):
        url = asyncpg_url(os.environ["DATABASE_URL"])
        print("Using DATABASE_URL from the environment")
    else:
        import pgserver

        DEVDB_DIR.mkdir(parents=True, exist_ok=True)
        recover_if_unclean(DEVDB_DIR / "pgdata")
        server = pgserver.get_server(DEVDB_DIR / "pgdata", cleanup_mode="stop")
        url = asyncpg_url(server.get_uri())
        print(f"Embedded Postgres data dir: {DEVDB_DIR / 'pgdata'}")
    os.environ["DATABASE_URL"] = url  # inherited by the reload worker process

    migrate(url)

    import uvicorn

    with contextlib.suppress(KeyboardInterrupt):
        uvicorn.run(
            "app.main:app_from_env",
            factory=True,
            host=HOST,
            port=PORT,
            reload=True,
            timeout_graceful_shutdown=3,
            access_log=False,  # it would print share tokens; the app logs requests itself
            reload_dirs=[str(BACKEND_DIR / "app")],
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""The real backend for business*.spec.ts: its own port, Postgres and storage under .tmp/.

Run with the backend's environment (see business.playwright.config.ts). `--stop` shuts the
embedded Postgres down afterwards. RUNE_BACKEND_DIR can point at another checkout of backend/.
"""

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
BACKEND = Path(os.environ.get("RUNE_BACKEND_DIR") or ROOT / "backend").resolve()
DATA = ROOT / ".tmp" / "business-e2e"
sys.path.insert(0, str(BACKEND))

from app import embedded  # noqa: E402  (needs the path above)


def stop() -> None:
    if (DATA / "pgdata" / "PG_VERSION").is_file():
        suffix = ".exe" if os.name == "nt" else ""
        subprocess.run(
            [
                str(embedded.pg_bin() / f"pg_ctl{suffix}"),
                "-D",
                str(DATA / "pgdata"),
                "-m",
                "fast",
                "stop",
            ],
            check=False,
        )


def serve(port: int) -> None:
    os.chdir(BACKEND)
    os.environ.update(
        APP_ENV="dev",
        RUN_WORKER="true",
        RATE_LIMIT_ENABLED="false",
        VAR_DIR=str(DATA / "var"),
        PUBLIC_APP_URL=os.environ.get("PUBLIC_APP_URL", "http://127.0.0.1:5195"),
        SMTP_HOST="",
    )
    os.environ["JWT_SECRET"] = embedded.jwt_secret(DATA)

    import pgserver
    import uvicorn

    DATA.mkdir(parents=True, exist_ok=True)
    embedded.recover_if_unclean(DATA / "pgdata")
    server = pgserver.get_server(DATA / "pgdata", cleanup_mode="stop")
    os.environ["DATABASE_URL"] = embedded.asyncpg_url(server.get_uri())
    embedded.migrate(os.environ["DATABASE_URL"])
    uvicorn.run("app.main:app_from_env", factory=True, host="127.0.0.1", port=port)


if __name__ == "__main__":
    if "--stop" in sys.argv:
        stop()
    else:
        serve(int(sys.argv[1]))

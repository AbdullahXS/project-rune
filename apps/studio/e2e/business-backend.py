"""The real backend for business*.spec.ts: its own port, Postgres and storage under .tmp/.

Run with the backend's environment (see business.playwright.config.ts). `--stop` shuts the
embedded Postgres down afterwards. RUNE_BACKEND_DIR can point at another checkout of backend/.
"""

import os
import subprocess
import sys
import threading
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


# All move together with RUNE_E2E_PORT, as in business-ports.ts.
PORT = int(os.environ.get("RUNE_E2E_PORT") or 8031)
APP_PORT = PORT - 8031 + 5195
# The publishing server's own origin (ADR-0029): another host name, so it shares no cookies.
PUBLISH_PORT = PORT + 9
# The same server for two teams who do not let everybody in (business-sign-ups.spec.ts). Neither sends
# mail: nothing answers at that address, and the worker belongs to the first server.
CLOSED = {
    PORT + 1: {"sign_ups": "invited"},
    PORT + 2: {
        "sign_ups": "domains",
        "sign_up_domains": "studio.example",
        "smtp_host": "127.0.0.1",
        "smtp_port": 9,
        "smtp_from": "rune@studio.example",
    },
}


def serve(port: int) -> None:
    os.chdir(BACKEND)
    os.environ.update(
        APP_ENV="dev",
        RUN_WORKER="true",
        RATE_LIMIT_ENABLED="false",
        VAR_DIR=str(DATA / "var"),
        PUBLIC_APP_URL=os.environ.get("PUBLIC_APP_URL", f"http://127.0.0.1:{APP_PORT}"),
        SMTP_HOST="",
        PUBLISH_URL=f"http://sites.localhost:{PUBLISH_PORT}",
        PUBLISH_CHECK_URL=f"http://127.0.0.1:{PUBLISH_PORT}",
    )
    os.environ["JWT_SECRET"] = embedded.jwt_secret(DATA)

    import pgserver
    import uvicorn

    DATA.mkdir(parents=True, exist_ok=True)
    embedded.recover_if_unclean(DATA / "pgdata")
    server = pgserver.get_server(DATA / "pgdata", cleanup_mode="stop")
    os.environ["DATABASE_URL"] = embedded.asyncpg_url(server.get_uri())
    embedded.migrate(os.environ["DATABASE_URL"])
    threading.Thread(
        target=uvicorn.run,
        args=("app.publishing:app_from_env",),
        kwargs={"factory": True, "host": "127.0.0.1", "port": PUBLISH_PORT, "access_log": False},
        daemon=True,
    ).start()
    from app.core.config import Settings
    from app.main import create_app

    for closed, rules in CLOSED.items() if port == PORT else ():
        threading.Thread(
            target=uvicorn.run,
            args=(create_app(Settings(run_worker=False, **rules)),),
            kwargs={"host": "127.0.0.1", "port": closed, "access_log": False},
            daemon=True,
        ).start()
    uvicorn.run("app.main:app_from_env", factory=True, host="127.0.0.1", port=port, timeout_graceful_shutdown=3)


if __name__ == "__main__":
    if "--stop" in sys.argv:
        stop()
    else:
        serve(int(sys.argv[1]))

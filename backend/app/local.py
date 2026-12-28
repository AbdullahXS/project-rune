"""The Windows app's own service: `python -m app.local <data folder> <port>`.

It serves one computer. It listens on 127.0.0.1 only, keeps everything in the given folder, and
stops, with its database, as soon as the app that started it closes its end of standard input.
When it is ready it prints one line of JSON: the owner's sign-in, which the app uses by itself.
"""

import json
import os
import secrets
import sys
import threading
from pathlib import Path

from app.embedded import asyncpg_url, create_with_password, jwt_secret, migrate, recover_if_unclean

OWNER_EMAIL = "you@this-computer.local"
APP_ORIGIN = "http://tauri.localhost"


def owner(folder: Path) -> dict[str, str]:
    """The sign-in of the person at this computer, made once and kept beside the data it opens."""
    path = folder / "owner.json"
    if path.is_file():
        kept: dict[str, str] = json.loads(path.read_text(encoding="utf-8"))
        return kept
    made = {"email": OWNER_EMAIL, "password": secrets.token_urlsafe(32)}
    path.write_text(json.dumps(made), encoding="utf-8")
    return made


def settings(folder: Path, port: int) -> dict[str, str]:
    """Every setting the service depends on, so nothing is taken from the computer's environment."""
    return {
        "APP_ENV": "prod",
        "RUN_WORKER": "true",
        "JWT_SECRET": jwt_secret(folder),
        "VAR_DIR": str(folder / "var"),
        "STORAGE_BACKEND": "local",
        "CORS_ORIGINS": json.dumps([APP_ORIGIN]),
        "PUBLIC_APP_URL": f"http://127.0.0.1:{port}",
        "PUBLIC_API_URL": f"http://127.0.0.1:{port}",
        # One person on one computer: counting requests in the database only costs time.
        "RATE_LIMIT_BACKEND": "memory",
        "DEFAULT_PLAN": "unlimited",
    }


def main() -> int:
    folder, port = Path(sys.argv[1]).resolve(), int(sys.argv[2])
    # Standard output carries one line, for the app; everything else that is printed is log.
    answer, sys.stdout = sys.stdout, sys.stderr
    folder.mkdir(parents=True, exist_ok=True)
    os.chdir(folder)  # a stray .env elsewhere must not be read

    import email_validator
    import pgserver
    import uvicorn

    from app.core.config import Settings

    # ".local" means exactly this: a name that exists only here.
    email_validator.SPECIAL_USE_DOMAIN_NAMES.remove("local")
    for name in Settings.model_fields:
        os.environ.pop(name.upper(), None)
    os.environ.update(settings(folder, port))
    signin = owner(folder)
    os.environ["OWNER_PASSWORD"] = signin["password"]

    password = create_with_password(folder / "pgdata")
    recover_if_unclean(folder / "pgdata")
    database = pgserver.get_server(folder / "pgdata", cleanup_mode="stop")
    url = asyncpg_url(database.get_uri()).replace("postgres:@", f"postgres:{password}@", 1)
    os.environ["DATABASE_URL"] = url
    migrate(url)

    server = uvicorn.Server(
        uvicorn.Config(
            "app.main:app_from_env",
            factory=True,
            host="127.0.0.1",
            port=port,
            access_log=False,
            timeout_graceful_shutdown=3,
            log_level="warning",
        )
    )

    def announce() -> None:
        while not server.started:
            if server.should_exit:
                return
            threading.Event().wait(0.05)
        print(json.dumps(signin), file=answer, flush=True)

    def watch() -> None:
        sys.stdin.buffer.read()  # returns when the app is gone, however it ended
        server.should_exit = True

    threading.Thread(target=watch, daemon=True).start()
    threading.Thread(target=announce, daemon=True).start()
    server.run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

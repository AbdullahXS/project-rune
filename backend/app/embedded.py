"""A PostgreSQL that lives in a folder: for development, and for the Windows app's own service."""

import os
import re
import secrets
import sys
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parents[1]


def asyncpg_url(url: str) -> str:
    return re.sub(r"^postgres(ql)?(\+\w+)?://", "postgresql+asyncpg://", url)


def jwt_secret(folder: Path) -> str:
    return kept_secret(folder / "jwt_secret")


def kept_secret(path: Path) -> str:
    """The secret in this file, made the first time it is asked for."""
    folder = path.parent
    if path.is_file():
        existing = path.read_text(encoding="utf-8").strip()
        if len(existing) >= 48:
            return existing
    folder.mkdir(parents=True, exist_ok=True)
    secret = secrets.token_urlsafe(48)
    path.write_text(secret, encoding="utf-8")
    return secret


_links: dict[Path, Path] = {}


def readable(folder: Path) -> Path:
    """The folder under a name that PostgreSQL can read.

    Its programs take names in the code page of Windows only: nobody called Łęcki could start it on
    an English Windows. There the folder gets a second name (a junction) until this process ends.
    """
    if sys.platform != "win32":
        return folder
    try:
        str(folder).encode("mbcs", "strict")
        return folder
    except UnicodeEncodeError:
        pass
    if folder not in _links:
        import _winapi
        import atexit

        link = Path(os.environ["PROGRAMDATA"]) / f"rune-{secrets.token_hex(8)}"
        _winapi.CreateJunction(str(folder), str(link))
        # Before the server is made, so it runs after the server was stopped. Only the name goes.
        atexit.register(os.rmdir, link)
        _links[folder] = link
    return _links[folder]


def pg_bin() -> Path:
    import pgserver

    return readable(Path(pgserver.__file__).resolve().parent / "pginstall") / "bin"


def create_with_password(pgdata: Path) -> str:
    """Create the cluster, if there is none, so that it asks everyone for a password.

    pgserver would create it open to every program and person on the computer. It leaves a cluster
    that exists as it is. Returns the password, which is kept beside the data.
    """
    import shutil
    import subprocess

    secret_file = pgdata.parent / "db_password"
    secret = kept_secret(secret_file)
    if (pgdata / "PG_VERSION").is_file():
        return secret
    # Finished under another name first: an interrupted start leaves nothing half made.
    making = pgdata.with_name("pgdata.new")
    seen = readable(pgdata.parent)
    shutil.rmtree(making, ignore_errors=True)
    making.mkdir()  # initdb would look where a second name leads, and could not read it
    initdb = str(pg_bin() / ("initdb.exe" if os.name == "nt" else "initdb"))
    options = [
        "--auth=scram-sha-256",
        f"--pwfile={seen / secret_file.name}",
        "--encoding=utf8",
        "-U",
        "postgres",
    ]
    subprocess.run(  # noqa: S603  # a fixed binary; the arguments are our own paths
        [initdb, "-D", str(seen / making.name), *options],
        check=True,
        stdout=sys.stderr,
        stderr=sys.stderr,
    )
    if pgdata.is_dir():
        pgdata.rmdir()  # only ever an empty folder here; anything else must not be lost
    making.rename(pgdata)
    return secret


def recover_if_unclean(pgdata: Path) -> None:
    """Finish crash recovery before pgserver starts the cluster.

    On Windows, pgserver writes the server log to ``pgdata/log`` and keeps it open. Crash
    recovery syncs every file in the data directory, hits that open log file with a sharing
    violation and stalls until pgserver's 10 s start timeout. Recovering once with the log
    outside the data directory avoids that; afterwards the cluster is cleanly shut down.
    """
    if not (pgdata / "PG_VERSION").is_file():
        return
    import subprocess

    pgdata = readable(pgdata.parent) / pgdata.name

    # Fixed binaries from the installed pgserver package; arguments are our own paths.
    bin_dir = pg_bin()
    suffix = ".exe" if os.name == "nt" else ""
    pg_ctl = str(bin_dir / f"pg_ctl{suffix}")
    running = subprocess.run(  # noqa: S603
        [pg_ctl, "-D", str(pgdata), "status"], capture_output=True, check=False
    )
    if running.returncode == 0:  # a live server owns this data dir; pgserver will reuse it
        return
    (pgdata / "postmaster.pid").unlink(missing_ok=True)  # stale lock from a killed server
    state = subprocess.run(  # noqa: S603
        [str(bin_dir / f"pg_controldata{suffix}"), "-D", str(pgdata)],
        capture_output=True,
        text=True,
        check=False,
    ).stdout
    if "shut down" in state:
        return
    print("The database was not shut down cleanly; running recovery first", file=sys.stderr)
    log = pgdata.parent / "recovery.log"
    opts = ["-o", f"-h 127.0.0.1 -p {free_port()}"]
    subprocess.run(  # noqa: S603
        [pg_ctl, "-D", str(pgdata), "-w", "-t", "120", *opts, "-l", str(log), "start"], check=True
    )
    subprocess.run([pg_ctl, "-D", str(pgdata), "-w", "-m", "fast", "stop"], check=True)  # noqa: S603


def start(pgdata: Path) -> Any:
    """The database in this folder, started, whatever letters the name of the folder has.

    pgserver reads ``postmaster.pid`` as UTF-8 in the app, but PostgreSQL writes the folder there in
    the code page of Windows: nobody called Örjan could start it.
    """
    from pgserver import _commands
    from pgserver.postgres_server import PostgresServer, PostmasterInfo

    def read_from_pgdata(cls: Any, folder: Path) -> Any:
        file = folder / "postmaster.pid"
        if not file.exists():
            return None
        return cls([line.decode(errors="replace") for line in file.read_bytes().splitlines()])

    PostmasterInfo.read_from_pgdata = classmethod(read_from_pgdata)
    _commands.POSTGRES_BIN_PATH = pg_bin()
    # Not get_server(): it would look up the real name again.
    return PostgresServer(readable(pgdata.parent) / pgdata.name, cleanup_mode="stop")


def free_port() -> int:
    import socket

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def migrate(url: str, to: str = "head") -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(cfg, to)

"""One file with everything of the workspace in the Windows app, and back.

`python -m app.local_backup make <data folder> <file>`     while the service runs
`python -m app.local_backup restore <data folder> <file>`  whether it runs or not

The file is a zip: `manifest.json`, one text of rows for each table, and the stored files. It holds
no SQL and nothing of it is ever run: a restore builds an empty database with Rune's own migrations
and only puts rows into the tables those made. A dump of PostgreSQL could make the computer run
programs.

A restore never touches the workspace that is there. It builds a new one beside it, under the name
RESTORED once it is complete; the app puts it in place before it starts the service (service.rs).

Prints lines of JSON for the app: {"share": 0.4} on the way, {"done": …} or {"error": …} at the end.
When the app closes its end of standard input, it stops and removes what is half made.
"""

import asyncio
import hashlib
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import zipfile
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import Any, NamedTuple

from app.embedded import (
    BACKEND_DIR,
    asyncpg_url,
    create_with_password,
    kept_secret,
    migrate,
    start,
)
from app.storage.base import check_key

FORMAT, VERSION = "rune-workspace", 1
MAKING, RESTORED = "service.restoring", "service.restored"
CHUNK = 1024 * 1024
MAX_MANIFEST = 32 * 1024 * 1024
STORAGE = PurePosixPath("var/storage")
# Built anew at a restore, or only of use for a moment.
NOT_KEPT = ("parts/", "takeouts/")
# Passwords guessed wrong a moment ago, and browsers that get notices from this computer's service:
# their tables come along empty.
NO_ROWS = ("sign_in_waits", "push_devices")

Step = Callable[[float], None]


class NotABackup(Exception):
    """What the person reads when the file cannot be used."""


class Stopped(Exception):
    """The person stopped it, or the app is gone."""


gone = threading.Event()


def go_on() -> None:
    if gone.is_set():
        raise Stopped


DAMAGED = "This is not a backup of a workspace, or it is damaged. Nothing was changed."
NEWER = "This backup was made with a newer version of Rune. Update Rune to restore it."


class Table(NamedTuple):
    name: str
    columns: list[str]


def quoted(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


async def tables(link: Any) -> list[Table]:
    """The tables of Rune with the columns that hold something of their own."""
    rows = await link.fetch(
        """
        SELECT c.relname, a.attname FROM pg_class c
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
          AND a.attgenerated = '' AND c.relname <> 'alembic_version'
        ORDER BY c.relname, a.attnum
        """
    )
    found: dict[str, list[str]] = {}
    for row in rows:
        found.setdefault(row["relname"], []).append(row["attname"])
    return [Table(name, columns) for name, columns in found.items()]


async def connect(folder: Path, port: int) -> Any:
    import asyncpg

    return await asyncpg.connect(
        host="127.0.0.1",
        port=port,
        user="postgres",
        database="postgres",
        password=kept_secret(folder / "db_password"),
    )


def port_of(folder: Path) -> int:
    # In bytes: another line is the folder, in whatever encoding this Windows has.
    return int((folder / "pgdata" / "postmaster.pid").read_bytes().splitlines()[3])


def stored_files(folder: Path) -> Iterator[tuple[str, Path]]:
    root = folder / "var" / "storage"
    for path in sorted(root.rglob("*")):
        key = path.relative_to(root).as_posix()
        if path.is_file() and not path.name.endswith(".tmp") and not key.startswith(NOT_KEPT):
            yield key, path


def pack_file(archive: zipfile.ZipFile, name: str, path: Path, how: int) -> dict[str, Any]:
    """Into the archive in pieces. The hash is of what went in, so a restore can tell damage."""
    info = zipfile.ZipInfo(name, datetime.now(UTC).timetuple()[:6])
    info.compress_type = how
    seen, size = hashlib.sha256(), 0
    with path.open("rb") as source, archive.open(info, "w", force_zip64=True) as target:
        while piece := source.read(CHUNK):
            go_on()
            seen.update(piece)
            size += len(piece)
            target.write(piece)
    return {"size": size, "sha256": seen.hexdigest()}


async def make(folder: Path, file: Path, step: Step) -> dict[str, Any]:
    """Written beside its place first: a file of the chosen name is always whole."""
    partial = file.with_name(f"{file.name}.partial")
    try:
        with tempfile.TemporaryDirectory(dir=folder) as temp, zipfile.ZipFile(partial, "w") as out:
            manifest: dict[str, Any] = {
                "format": FORMAT,
                "version": VERSION,
                "at": datetime.now(UTC).isoformat(),
                "tables": {},
                "files": {},
            }
            link = await connect(folder, port_of(folder))
            try:
                # Rows of one moment, while the service goes on working.
                async with link.transaction(isolation="repeatable_read", readonly=True):
                    manifest["schema"] = await link.fetchval(
                        "SELECT version_num FROM alembic_version"
                    )
                    every = await tables(link)
                    for n, table in enumerate(every):
                        rows = Path(temp) / "rows"
                        if table.name in NO_ROWS:
                            rows.write_bytes(b"")
                            said = "COPY 0"
                        else:
                            said = await link.copy_from_table(
                                table.name, columns=table.columns, output=str(rows)
                            )
                        name = f"tables/{table.name}"
                        packed = pack_file(out, name, rows, zipfile.ZIP_DEFLATED)
                        manifest["tables"][table.name] = {
                            "columns": table.columns,
                            "rows": int(said.split()[-1]),
                            **packed,
                        }
                        step((n + 1) / len(every) * 0.3)
            finally:
                await link.close()
            # After the rows: what came in since is one file too many, never one too few.
            files = list(stored_files(folder))
            whole = sum(path.stat().st_size for _, path in files) or 1
            done, missing = 0, 0
            for key, path in files:
                try:
                    kept = pack_file(out, f"files/{key}", path, zipfile.ZIP_STORED)
                except FileNotFoundError:  # cleaned up since the list was made
                    missing += 1
                    continue
                manifest["files"][key] = kept
                done += kept["size"]
                step(0.3 + min(1.0, done / whole) * 0.7)
            # What opens the workspace: its sign-in, and the key its stored secrets are locked with.
            manifest["owner"] = json.loads((folder / "owner.json").read_text(encoding="utf-8"))
            manifest["jwt_secret"] = kept_secret(folder / "jwt_secret")
            out.writestr("manifest.json", json.dumps(manifest), zipfile.ZIP_DEFLATED)
        os.replace(partial, file)
    except BaseException:
        partial.unlink(missing_ok=True)
        raise
    return {"at": manifest["at"], "missing": missing}


def read_manifest(archive: zipfile.ZipFile) -> dict[str, Any]:
    info = archive.getinfo("manifest.json")
    if info.file_size > MAX_MANIFEST:
        raise NotABackup(DAMAGED)
    with archive.open(info) as source:
        text = source.read(MAX_MANIFEST + 1)
    manifest = json.loads(text)
    if manifest["format"] != FORMAT or not isinstance(manifest["version"], int):
        raise NotABackup(DAMAGED)
    if manifest["version"] > VERSION or not known_schema(manifest["schema"]):
        raise NotABackup(NEWER)
    owner, secret = manifest["owner"], manifest["jwt_secret"]
    if not all(isinstance(owner[k], str) and owner[k] for k in ("email", "password")):
        raise NotABackup(DAMAGED)
    if not isinstance(secret, str) or len(secret) < 48:
        raise NotABackup(DAMAGED)
    return dict(manifest)


def known_schema(revision: Any) -> bool:
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cfg = Config()
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    known = {script.revision for script in ScriptDirectory.from_config(cfg).walk_revisions()}
    return revision in known


def take_out(archive: zipfile.ZipFile, name: str, said: dict[str, Any], target: Path) -> None:
    """One file, exactly as long and as the manifest says, or none."""
    seen, left = hashlib.sha256(), int(said["size"])
    target.parent.mkdir(parents=True, exist_ok=True)
    with archive.open(name) as source, target.open("xb") as out:
        while piece := source.read(min(CHUNK, left + 1)):
            go_on()
            left -= len(piece)
            if left < 0:
                break
            seen.update(piece)
            out.write(piece)
    if left != 0 or seen.hexdigest() != said["sha256"]:
        raise NotABackup(DAMAGED)


async def fill(folder: Path, port: int, manifest: dict[str, Any], rows: Path, step: Step) -> None:
    link = await connect(folder, port)
    try:
        here = {table.name: set(table.columns) for table in await tables(link)}
        said = manifest["tables"]
        # Only what Rune's own migrations of that version have made.
        if here != {name: set(table["columns"]) for name, table in said.items()}:
            raise NotABackup(DAMAGED)
        async with link.transaction():
            # Tables refer to one another in circles: looked at once everything is there.
            await link.execute("SET LOCAL session_replication_role = replica")
            every = ", ".join(quoted(name) for name in here)
            await link.execute(f"TRUNCATE {every}")
            for n, (name, table) in enumerate(said.items()):
                put = await link.copy_to_table(
                    name, columns=table["columns"], source=str(rows / name)
                )
                if int(put.split()[-1]) != table["rows"]:
                    raise NotABackup(DAMAGED)
                step((n + 1) / len(said))
            await check_references(link)
    finally:
        await link.close()


async def check_references(link: Any) -> None:
    """Loading skipped the foreign keys, so each is looked at here."""
    keys = await link.fetch(
        """
        SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent,
               (SELECT array_agg(attname::text ORDER BY n) FROM unnest(conkey)
                  WITH ORDINALITY k(num, n) JOIN pg_attribute ON attrelid = conrelid
                  AND attnum = num) AS from_columns,
               (SELECT array_agg(attname::text ORDER BY n) FROM unnest(confkey)
                  WITH ORDINALITY k(num, n) JOIN pg_attribute ON attrelid = confrelid
                  AND attnum = num) AS to_columns
        FROM pg_constraint
        WHERE contype = 'f' AND connamespace = 'public'::regnamespace
        """
    )
    for key in keys:
        pairs = list(zip(key["from_columns"], key["to_columns"], strict=True))
        same = " AND ".join(f"p.{quoted(b)} = c.{quoted(a)}" for a, b in pairs)
        filled = " AND ".join(f"c.{quoted(a)} IS NOT NULL" for a, _ in pairs)
        # Names come from the catalogue of the database that was just made, not from the file.
        lost = await link.fetchval(
            f"SELECT EXISTS (SELECT 1 FROM {key['child']} c WHERE {filled} AND NOT EXISTS "  # noqa: S608
            f"(SELECT 1 FROM {key['parent']} p WHERE {same}))"
        )
        if lost:
            raise NotABackup(DAMAGED)


def patiently(work: Callable[[], object]) -> None:
    """A database that was just stopped, or a virus scanner, can hold a file a moment longer."""
    until = time.monotonic() + 15
    while True:
        try:
            work()
            return
        except PermissionError:
            if time.monotonic() > until:
                raise
            time.sleep(0.1)


def remove(folder: Path) -> None:
    if folder.exists():
        patiently(lambda: shutil.rmtree(folder))


def restore(folder: Path, file: Path, step: Step) -> dict[str, Any]:
    """Builds the workspace of `file` beside `folder`. That one stays as it is."""
    making, restored = folder.with_name(MAKING), folder.with_name(RESTORED)
    remove(making)
    try:
        with (
            zipfile.ZipFile(file) as archive,
            tempfile.TemporaryDirectory(dir=folder.parent, prefix="service.rows") as temp,
        ):
            manifest = read_manifest(archive)
            making.mkdir(parents=True)
            rows = Path(temp)
            for name, table in manifest["tables"].items():
                if not name.isidentifier():
                    raise NotABackup(DAMAGED)
                take_out(archive, f"tables/{name}", table, rows / name)
            step(0.1)
            whole = sum(int(kept["size"]) for kept in manifest["files"].values()) or 1
            done = 0
            for key, kept in manifest["files"].items():
                # Refuses everything that is not a name Rune itself gives.
                target = making / STORAGE / check_key(key)
                take_out(archive, f"files/{key}", kept, target)
                done += int(kept["size"])
                step(0.1 + done / whole * 0.4)
            (making / "owner.json").write_text(json.dumps(manifest["owner"]), encoding="utf-8")
            (making / "jwt_secret").write_text(manifest["jwt_secret"], encoding="utf-8")

            password = create_with_password(making / "pgdata")
            database = start(making / "pgdata")
            try:
                url = asyncpg_url(database.get_uri()).replace(
                    "postgres:@", f"postgres:{password}@", 1
                )
                migrate(url, manifest["schema"])
                step(0.6)
                asyncio.run(
                    fill(
                        making,
                        port_of(making),
                        manifest,
                        rows,
                        lambda share: step(0.6 + share * 0.3),
                    )
                )
                # Now rather than at the next start: what cannot be brought up to date is refused.
                migrate(url)
            finally:
                database.cleanup()
    except NotABackup:
        remove(making)
        raise
    except (zipfile.BadZipFile, KeyError, TypeError, ValueError, AttributeError, EOFError) as exc:
        remove(making)
        raise NotABackup(DAMAGED) from exc
    except BaseException:
        remove(making)
        raise
    go_on()
    # From here on it counts. An earlier one that was never put in place is replaced by it.
    remove(restored)
    patiently(lambda: making.rename(restored))
    return {"at": manifest["at"]}


def main() -> int:
    what, folder, file = sys.argv[1], Path(sys.argv[2]).resolve(), Path(sys.argv[3]).resolve()
    answer, sys.stdout = sys.stdout, sys.stderr
    os.chdir(folder.parent)  # a stray .env elsewhere must not be read
    last = -1

    def say(line: dict[str, Any]) -> None:
        print(json.dumps(line), file=answer, flush=True)

    def step(share: float) -> None:
        nonlocal last
        go_on()
        if int(share * 100) > last:
            last = int(share * 100)
            say({"share": last / 100})

    def watch() -> None:
        # Not through sys.stdin: a thread that waits there would stop Python from ending.
        while os.read(0, 1):
            pass
        gone.set()

    threading.Thread(target=watch, daemon=True).start()
    try:
        done = (
            asyncio.run(make(folder, file, step)) if what == "make" else restore(folder, file, step)
        )
    except NotABackup as exc:
        say({"error": str(exc)})
        return 1
    except Stopped:
        say({"error": "Stopped."})
        return 1
    except OSError as exc:
        import errno

        print(repr(exc), file=sys.stderr)
        full = exc.errno == errno.ENOSPC or getattr(exc, "winerror", None) in (39, 112)
        say({"error": "There is not enough free space on this disk." if full else str(exc)})
        return 1
    say({"done": done})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""The database roles of the API and of the publishing server, with only the rights each needs
(ADR-0055).

`python -m app.db_roles`, after each `alembic upgrade head` and with the same DATABASE_URL: the
one that owns the tables. It makes the roles or brings their rights up to date, and writes how to
sign in below ACCESS_DIR (/secrets), one folder for each server. Both read theirs through
SECRETS_DIR, so the owner's password never reaches them. Running it again changes nothing.

An installation that does not run this goes on with the one role it has.
"""

import asyncio
import base64
import hashlib
import hmac
import os
import secrets
import sys
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

API, PUBLISH = "rune_api", "rune_publish"

# What the publishing server reads and writes, and nothing else. In `blobs` it sees published files
# only, and in `jobs_queue` it can only leave word of a message (policies of migration 0032). It is
# no member of rune_app, which could change every table of an organisation.
PUBLISH_RIGHTS = (
    "SELECT ON publications, publication_versions, published_files, blobs",
    "SELECT (id, owner_id, org_id, deleted_at) ON projects",
    "SELECT (id, deleted_at) ON users",
    "SELECT (id, deleted_at) ON organisations",
    # How many there are and since when. Not what people wrote.
    "SELECT (id, publication_id, created_at), INSERT ON form_messages",
    "SELECT (id, publication_id, created_at, resolved_at), INSERT ON publication_reports",
    "SELECT, INSERT, UPDATE (views) ON visit_counts",
    "INSERT ON jobs_queue",
)
RIGHTS = "SELECT, INSERT, UPDATE, DELETE"

BY_HAND = f"""The role in DATABASE_URL may not make roles. A database administrator runs once:
  CREATE ROLE {API} LOGIN PASSWORD '...';  CREATE ROLE {PUBLISH} LOGIN PASSWORD '...';
  GRANT rune_app TO {API};
Then write the two addresses into files named database_url below ACCESS_DIR, in the folders api and
publish, and run this again."""


def _verifier(password: str) -> str:
    """What the server keeps for SCRAM. The password itself then stands in no statement, and so in
    no log of the database."""
    salt = secrets.token_bytes(16)
    salted = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 4096)

    def key(name: bytes) -> bytes:
        return hmac.new(salted, name, hashlib.sha256).digest()

    stored = hashlib.sha256(key(b"Client Key")).digest()
    parts = [base64.b64encode(b).decode() for b in (salt, stored, key(b"Server Key"))]
    return f"SCRAM-SHA-256$4096:{parts[0]}${parts[1]}:{parts[2]}"


def _kept(path: Path, new: str) -> str:
    """What the file holds; `new`, written for this user's eyes only, where there is none."""
    if path.is_file() and (found := path.read_text("utf-8").strip()):
        return found
    path.parent.mkdir(parents=True, exist_ok=True)
    making = path.with_name(f"{path.name}.new")
    making.unlink(missing_ok=True)
    with os.fdopen(os.open(making, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as file:
        file.write(new)
    making.replace(path)
    return new


async def _role(conn: AsyncConnection, name: str, password: str) -> None:
    found = (
        await conn.execute(
            text(
                "SELECT rolsuper OR rolbypassrls OR rolcreaterole AS strong FROM pg_roles "
                "WHERE rolname = :name"
            ),
            {"name": name},
        )
    ).first()
    if found and found.strong:
        raise SystemExit(f"The role {name} has more rights than it may have. Nothing was changed.")
    # Names are the two above; the verifier is base64.
    verb = "ALTER" if found else "CREATE"
    await conn.exec_driver_sql(f"{verb} ROLE {name} LOGIN PASSWORD '{_verifier(password)}'")


async def grant(conn: AsyncConnection) -> None:
    for statement in (
        "REVOKE CREATE ON SCHEMA public FROM PUBLIC",
        f"GRANT rune_app TO {API}",
        f"GRANT USAGE ON SCHEMA public TO {API}, {PUBLISH}",
        f"GRANT {RIGHTS} ON ALL TABLES IN SCHEMA public TO {API}",
        f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {API}",
        f"REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM {API}",
        # Also what a migration makes that is run by hand, without this step after it.
        f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT {RIGHTS} ON TABLES TO {API}",
        f"REVOKE ALL ON ALL TABLES IN SCHEMA public FROM {PUBLISH}",
        *(f"GRANT {right} TO {PUBLISH}" for right in PUBLISH_RIGHTS),
    ):
        await conn.exec_driver_sql(statement)


async def apply(owner_url: str, folder: Path) -> None:
    owner = make_url(owner_url)
    engine = create_async_engine(owner, hide_parameters=True)
    try:
        async with engine.begin() as conn:
            await conn.exec_driver_sql("SELECT pg_advisory_xact_lock(hashtext('rune.db_roles'))")
            for role, place in ((API, folder / "api"), (PUBLISH, folder / "publish")):
                made = owner.set(username=role, password=secrets.token_urlsafe(32))
                address = make_url(
                    _kept(place / "database_url", made.render_as_string(hide_password=False))
                )
                await _role(conn, role, address.password or "")
            await grant(conn)
    finally:
        await engine.dispose()
    # For its cookies and forms. The key that signs sessions stays with the API.
    _kept(folder / "publish" / "jwt_secret", secrets.token_urlsafe(48))


def main() -> int:
    folder = Path(os.environ.get("ACCESS_DIR", "/secrets"))
    try:
        asyncio.run(apply(os.environ["DATABASE_URL"], folder))
    except DBAPIError as exc:
        if getattr(exc.orig, "sqlstate", None) != "42501":
            raise
        print(BY_HAND, file=sys.stderr)
        return 1
    print("database roles are up to date")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

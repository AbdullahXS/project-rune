"""The service inside the Windows app, started as the app starts it."""

import asyncio
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

import asyncpg
import httpx
import pytest

BACKEND = Path(__file__).resolve().parents[2]


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


async def database_opens(port: int, password: str | None) -> bool:
    try:
        link = await asyncpg.connect(
            host="127.0.0.1", port=port, user="postgres", database="postgres", password=password
        )
    except (asyncpg.InvalidPasswordError, asyncpg.InvalidAuthorizationSpecificationError):
        return False
    await link.close()
    return True


@pytest.fixture
def place():
    """An ordinary folder. pytest's own are private to their owner. For an administrator that is the
    group of administrators, and PostgreSQL gives up that membership before it starts."""
    path = Path(tempfile.gettempdir()) / f"rune-service-{uuid.uuid4().hex}"
    path.mkdir()
    yield path
    shutil.rmtree(path, ignore_errors=True)


# It is part of the Windows app only. Elsewhere pgserver listens on a socket, not a port, and cannot
# start in a folder with a space or an apostrophe in its name. CI runs this in the Windows job.
@pytest.mark.skipif(os.name != "nt", reason="part of the Windows app only")
@pytest.mark.integration
def test_starts_serves_its_owner_and_stops_with_the_app(place):
    folder, port = place / "Örjan's folder", free_port()
    # Settings of the computer it runs on must not leak in.
    env = {**os.environ, "APP_ENV": "dev", "DATABASE_URL": "nowhere", "S3_BUCKET": "theirs"}
    base = f"http://127.0.0.1:{port}"
    kept = None
    for run in range(2):
        with open(place / f"log{run}", "wb") as log:
            process = subprocess.Popen(  # noqa: S603
                [sys.executable, "-m", "app.local", str(folder), str(port)],
                cwd=BACKEND,
                env=env,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
            )
        try:
            line = process.stdout.readline()
            if not line:
                process.wait(30)
                pytest.fail((place / f"log{run}").read_bytes().decode(errors="replace")[-3000:])
            owner = json.loads(line)
            assert kept in (None, owner)
            kept = owner
            if run == 0:
                made = httpx.post(base + "/auth/register", json=owner)
                assert made.status_code == 201, made.text
            stranger = {"email": "someone@example.com", "password": "a-long-enough-password"}
            refused = httpx.post(base + "/auth/register", json=stranger)
            assert refused.status_code == 403, refused.text
            answer = httpx.post(base + "/auth/login", json={**owner, "client": "desktop"})
            assert answer.status_code == 200, answer.text
            assert answer.json()["access_token"]
            origin = {"Origin": "https://elsewhere.example"}
            assert (
                "access-control-allow-origin"
                not in httpx.get(base + "/health", headers=origin).headers
            )
            ours = httpx.get(base + "/health", headers={"Origin": "http://tauri.localhost"})
            assert ours.headers["access-control-allow-origin"] == "http://tauri.localhost"
            # Other programs and people on this computer can reach the port, but not the data.
            db = int((folder / "pgdata" / "postmaster.pid").read_text().splitlines()[3])
            secret = folder / "db_password"
            assert not asyncio.run(database_opens(db, "guess"))
            assert secret.is_file()
            assert asyncio.run(database_opens(db, secret.read_text(encoding="utf-8").strip()))
        finally:
            process.stdin.close()
            assert process.wait(30) == 0
        assert not (folder / "pgdata" / "postmaster.pid").exists()

"""The service inside the Windows app, started as the app starts it."""

import json
import os
import socket
import subprocess
import sys
from pathlib import Path

import httpx
import pytest

BACKEND = Path(__file__).resolve().parents[2]


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.mark.integration
def test_starts_serves_its_owner_and_stops_with_the_app(tmp_path):
    folder, port = tmp_path / "Örjan's folder", free_port()
    # Settings of the computer it runs on must not leak in.
    env = {**os.environ, "APP_ENV": "dev", "DATABASE_URL": "nowhere", "S3_BUCKET": "theirs"}
    base = f"http://127.0.0.1:{port}"
    kept = None
    for run in range(2):
        with open(tmp_path / f"log{run}", "wb") as log:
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
            assert line, (tmp_path / f"log{run}").read_text(encoding="utf-8")[-2000:]
            owner = json.loads(line)
            assert kept in (None, owner)
            kept = owner
            if run == 0:
                made = httpx.post(base + "/auth/register", json=owner)
                assert made.status_code == 201, made.text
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
        finally:
            process.stdin.close()
            assert process.wait(30) == 0
        assert not (folder / "pgdata" / "postmaster.pid").exists()

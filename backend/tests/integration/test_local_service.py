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
from contextlib import contextmanager
from pathlib import Path

import asyncpg
import httpx
import pytest

from tests.integration.biz import Actor, make_org, make_project, make_workspace, ok, save
from tests.integration.prod import Studio, make_delivery, make_job, make_review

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


@contextmanager
def running(folder: Path, log: Path):
    """The service on this folder, and the sign-in it hands to the app."""
    port = free_port()
    with open(log, "wb") as out:
        process = subprocess.Popen(  # noqa: S603
            [sys.executable, "-m", "app.local", str(folder), str(port)],
            cwd=BACKEND,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=out,
        )
    try:
        line = process.stdout.readline()
        if not line:
            process.wait(30)
            pytest.fail(log.read_bytes().decode(errors="replace")[-3000:])
        yield f"http://127.0.0.1:{port}", json.loads(line)
    finally:
        process.stdin.close()
        assert process.wait(30) == 0


async def signed_in(client: httpx.AsyncClient, owner: dict) -> Actor:
    answer = ok(await client.post("/auth/login", json={**owner, "client": "desktop"}))
    client.headers["Authorization"] = f"Bearer {answer['access_token']}"
    return Actor(client, answer["user"]["id"], owner["email"])


async def everything(owner: Actor, base: str, project: str, delivery: str, item: str) -> dict:
    """What somebody would look for on their new computer."""

    def lasting(value):
        # Addresses with a signature or the port of the moment are made anew each time.
        if isinstance(value, dict):
            return {k: lasting(v) for k, v in value.items() if "url" not in k and "token" not in k}
        return [lasting(v) for v in value] if isinstance(value, list) else value

    paths = {name: f"{base}/{name}" for name in ("clients", "jobs", "reviews", "deliveries")}
    paths |= {"project": f"/projects/{project}", "delivery": f"{base}/deliveries/{delivery}"}
    seen = {name: lasting(ok(await owner.get(path))) for name, path in paths.items()}
    file = await owner.get(f"{base}/deliveries/{delivery}/items/{item}/download")
    assert file.status_code == 200, file.text
    return {**seen, "file": file.content}


@pytest.mark.skipif(os.name != "nt", reason="part of the Windows app only")
@pytest.mark.integration
def test_its_folder_can_be_copied_to_another_computer(place):
    """As docs/guides/keeping-work.md tells people to: close Rune, copy the folder, put it back."""
    first, copy, second = place / "first", place / "stick" / "service", place / "second"

    async def work(base: str, owner: dict) -> tuple:
        async with httpx.AsyncClient(base_url=base, timeout=30) as client:
            made = await client.post("/auth/register", json=owner)
            assert made.status_code == 201, made.text
            me = await signed_in(client, owner)
            org = await make_org(me)
            at = f"/orgs/{org}"
            customer = ok(await me.post(f"{at}/clients", json={"name": "Müller & Co"}), 201)["id"]
            ws = await make_workspace(me, org, "Spring", client_id=customer)
            project = await make_project(me, org, ws)
            document = project["document"]
            next(iter(document["pages"].values()))["name"] = "The page we made"
            ok(await save(me, project, document))
            studio = Studio(org, at, customer, ws, me, me, me, project, {})
            await make_job(studio)
            await make_review(studio)
            delivery, item = await make_delivery(studio)
            known = (at, project["id"], delivery, item["id"])
            return known, await everything(me, *known)

    with running(first, place / "first.log") as (base, owner):
        known, before = asyncio.run(work(base, owner))
    assert [c["name"] for c in listed(before["clients"])] == ["Müller & Co"]
    for name in ("jobs", "reviews", "deliveries"):
        assert len(listed(before[name])) == 1, name

    shutil.copytree(first, copy)
    shutil.rmtree(first)
    shutil.copytree(copy, second)

    async def look(base: str, owner: dict) -> dict:
        async with httpx.AsyncClient(base_url=base, timeout=30) as client:
            return await everything(await signed_in(client, owner), *known)

    with running(second, place / "second.log") as (base, there):
        assert there == owner
        assert asyncio.run(look(base, there)) == before


def listed(answer) -> list:
    return answer if isinstance(answer, list) else answer["items"]

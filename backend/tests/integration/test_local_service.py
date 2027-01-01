"""The service inside the Windows app, started as the app starts it."""

import asyncio
import hashlib
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import uuid
import zipfile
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
    # No code page has all of these letters, so PostgreSQL could not read this name by itself.
    folder, port = place / "Örjan Łęcki 李's folder", free_port()
    # Settings of the computer it runs on must not leak in.
    env = {**os.environ, "APP_ENV": "dev", "DATABASE_URL": "nowhere", "S3_BUCKET": "theirs"}
    base = f"http://127.0.0.1:{port}"
    kept = None
    for run in range(2):
        with open(place / f"log{run}", "wb") as log:
            process = subprocess.Popen(  # noqa: S603
                [sys.executable, "-X", "utf8", "-m", "app.local", str(folder), str(port)],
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
        assert not list(Path(os.environ["PROGRAMDATA"]).glob("rune-*"))


@contextmanager
def running(folder: Path, log: Path):
    """The service on this folder, and the sign-in it hands to the app."""
    port = free_port()
    with open(log, "wb") as out:
        process = subprocess.Popen(  # noqa: S603
            [sys.executable, "-X", "utf8", "-m", "app.local", str(folder), str(port)],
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


async def fill_workspace(base: str, owner: dict) -> tuple:
    """A client, a job, a review and a delivery, as somebody makes them in the app."""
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


async def look(base: str, owner: dict, known: tuple) -> dict:
    async with httpx.AsyncClient(base_url=base, timeout=30) as client:
        return await everything(await signed_in(client, owner), *known)


@pytest.mark.skipif(os.name != "nt", reason="part of the Windows app only")
@pytest.mark.integration
def test_its_folder_can_be_copied_to_another_computer(place):
    """Close Rune, copy the folder, put it back: what a person can do without the app's help."""
    first, copy, second = place / "first", place / "stick" / "service", place / "second"
    with running(first, place / "first.log") as (base, owner):
        known, before = asyncio.run(fill_workspace(base, owner))
    assert [c["name"] for c in listed(before["clients"])] == ["Müller & Co"]
    for name in ("jobs", "reviews", "deliveries"):
        assert len(listed(before[name])) == 1, name

    shutil.copytree(first, copy)
    shutil.rmtree(first)
    shutil.copytree(copy, second)
    with running(second, place / "second.log") as (base, there):
        assert there == owner
        assert asyncio.run(look(base, there, known)) == before


def backup(what: str, folder: Path, file: Path, stop_at=2.0) -> tuple[int, list[dict]]:
    """As the app runs it (service.rs). The person stops it, or closes the app, at `stop_at`."""
    with subprocess.Popen(  # noqa: S603
        [sys.executable, "-X", "utf8", "-m", "app.local_backup", what, str(folder), str(file)],
        cwd=BACKEND,
        stdin=subprocess.PIPE if stop_at else subprocess.DEVNULL,
        stdout=subprocess.PIPE,
    ) as run:
        lines = []
        for line in run.stdout:
            lines.append(json.loads(line))
            if lines[-1].get("share", 0) >= stop_at > 0:
                run.stdin.close()
        code = run.wait(60)
    return code, lines


async def leave_traces(base: str, folder: Path, owner: dict) -> None:
    """A password typed wrong, and a browser that shows notices."""
    async with httpx.AsyncClient(base_url=base, timeout=30) as client:
        wrong = {**owner, "password": "not-the-password", "client": "desktop"}
        assert (await client.post("/auth/login", json=wrong)).status_code == 401
    link = await asyncpg.connect(
        host="127.0.0.1",
        port=int((folder / "pgdata" / "postmaster.pid").read_text().splitlines()[3]),
        user="postgres",
        database="postgres",
        password=(folder / "db_password").read_text(encoding="utf-8").strip(),
    )
    await link.execute(
        "INSERT INTO push_devices (id, user_id, session_id, endpoint, p256dh, auth) "
        "SELECT gen_random_uuid(), id, gen_random_uuid(), 'https://push.example/1', 'k', 'a' "
        "FROM users LIMIT 1"
    )
    for table in ("sign_in_waits", "push_devices"):
        assert await link.fetchval(f"SELECT count(*) FROM {table}"), table  # noqa: S608
    await link.close()


def rewritten(source: Path, target: Path, change) -> Path:
    """The same archive with other contents: `change` gets every name with its bytes."""
    with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, "w") as new:
        entries = {name: old.read(name) for name in old.namelist()}
        for name, data in change(entries).items():
            new.writestr(name, data)
    return target


def with_manifest(change):
    def apply(entries: dict) -> dict:
        manifest = json.loads(entries["manifest.json"])
        change(manifest, entries)
        return {**entries, "manifest.json": json.dumps(manifest).encode()}

    return apply


@pytest.mark.skipif(os.name != "nt", reason="part of the Windows app only")
@pytest.mark.integration
def test_a_backup_brings_everything_back_and_never_harms_what_is_there(place):
    here, there = place / "Örjan Łęcki 李's" / "service", place / "new computer" / "service"
    file = place / "Rune workspace.runeworkspace"
    with running(here, place / "here.log") as (base, owner):
        known, before = asyncio.run(fill_workspace(base, owner))
        asyncio.run(leave_traces(base, here, owner))
        code, said = backup("make", here, file)  # while the service works
        assert code == 0, said
        assert said[-1]["done"]["missing"] == 0
        assert [line["share"] for line in said[:-1]] == sorted(line["share"] for line in said[:-1])
        assert asyncio.run(look(base, owner, known)) == before
        code, said = backup("make", here, place / "stopped", stop_at=0)
        assert (code, said[-1]) == (1, {"error": "Stopped."})
    assert [p.name for p in place.iterdir() if p.is_file() and p.suffix != ".log"] == [file.name]

    with zipfile.ZipFile(file) as archive:
        rows = {
            n: t["rows"] for n, t in json.loads(archive.read("manifest.json"))["tables"].items()
        }
    assert rows["users"] == 1
    assert (rows["sign_in_waits"], rows["push_devices"]) == (0, 0)  # of this moment and computer

    # A computer without a workspace.
    there.parent.mkdir()
    code, said = backup("restore", there, file)
    assert code == 0, said
    assert said[-1]["done"]["at"]
    assert [p.name for p in there.parent.iterdir()] == ["service.restored"]
    (there.parent / "service.restored").rename(there)
    with running(there, place / "there.log") as (base, signin):
        assert signin == owner
        assert asyncio.run(look(base, signin, known)) == before
    assert (there / "db_password").read_text() != (here / "db_password").read_text()

    def damaged(manifest, entries):
        name = next(n for n in entries if n.startswith("files/"))
        entries[name] = b"x" + entries[name][1:]

    def cut(manifest, entries):
        name = next(n for n in entries if n.startswith("files/"))
        entries[name] = entries[name][:-1]

    def elsewhere(manifest, entries):
        key = next(iter(manifest["files"]))
        manifest["files"]["../../outside"] = manifest["files"].pop(key)
        entries["files/../../outside"] = entries.pop(f"files/{key}")

    def other_table(manifest, entries):
        manifest["tables"]["pg_authid"] = manifest["tables"]["users"]
        entries["tables/pg_authid"] = entries["tables/users"]

    def nobody(manifest, entries):
        """Rows that name an account the file does not have."""
        table = manifest["tables"]["users"]
        table.update(rows=0, size=0, sha256=hashlib.sha256(b"").hexdigest())
        entries["tables/users"] = b""

    def newer(manifest, entries):
        manifest["schema"] = "9999"

    refused = {
        "damaged": (damaged, "damaged"),
        "cut": (cut, "damaged"),
        "elsewhere": (elsewhere, "damaged"),
        "other_table": (other_table, "damaged"),
        "nobody": (nobody, "damaged"),
        "newer": (newer, "newer version"),
    }
    kept = sorted(p.name for p in here.parent.iterdir())
    for name, (change, words) in refused.items():
        bad = rewritten(file, place / f"{name}.runeworkspace", with_manifest(change))
        code, said = backup("restore", here, bad)
        assert code == 1, name
        assert words in said[-1]["error"], name
        assert sorted(p.name for p in here.parent.iterdir()) == kept, name
    code, said = backup("restore", here, file, stop_at=0.6)  # its database runs
    assert (code, said[-1]) == (1, {"error": "Stopped."})
    assert sorted(p.name for p in here.parent.iterdir()) == kept
    (place / "text.runeworkspace").write_text("no archive")
    code, said = backup("restore", here, place / "text.runeworkspace")
    assert (code, "damaged" in said[-1]["error"]) == (1, True)
    assert not (place / "outside").exists()
    with running(here, place / "after.log") as (base, signin):
        assert asyncio.run(look(base, signin, known)) == before


def listed(answer) -> list:
    return answer if isinstance(answer, list) else answer["items"]

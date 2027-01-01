"""One personal account cannot fill the disk, where whoever runs the server has set a limit."""

import asyncio

import pytest

from app.main import create_app
from tests.integration.biz import file_part, make_org, make_workspace, ok, png, upload_resource
from tests.integration.conftest import make_client, register

pytestmark = pytest.mark.integration

LIMIT = 60_000


def noise(seed: int, size: int = 100) -> bytes:
    """A picture that does not get small: about 30 KB for 100 x 100."""
    import io
    import random

    from PIL import Image

    out = io.BytesIO()
    pixels = random.Random(seed).randbytes(size * size * 3)  # noqa: S311
    Image.frombytes("RGB", (size, size), pixels).save(out, "PNG")
    return out.getvalue()


@pytest.fixture
async def limited(app, db_settings):
    """The same server with a limit for personal accounts, and somebody signed in to it."""
    made = create_app(db_settings.model_copy(update={"personal_storage_bytes": LIMIT}))
    async with make_client(made) as client:
        client.headers["X-Rune-CSRF"] = "1"
        ok(await register(client, "ann@example.com"), 201)
        yield client
    await made.state.engine.dispose()


async def new_project(client, name: str = "Mine") -> str:
    return ok(await client.post("/projects", json={"name": name}), 201)["id"]


async def upload(client, project: str, data: bytes):
    return await client.post(f"/projects/{project}/assets", files=file_part(data))


def full(response) -> dict:
    assert response.status_code == 402, response.text
    error = response.json()["error"]
    assert error["code"] == "storage_full"
    return error["details"]


async def test_there_is_no_limit_unless_one_is_set(user_a):
    user_a.headers["X-Rune-CSRF"] = "1"
    project = await new_project(user_a)
    for n in range(4):
        assert (await upload(user_a, project, noise(n))).status_code == 201
    shown = ok(await user_a.get("/auth/storage"))
    assert shown["max"] is None and shown["used"] > 100_000


async def test_uploads_stop_at_the_limit(limited):
    project = await new_project(limited)
    first = noise(1)
    assert (await upload(limited, project, first)).status_code == 201
    used = ok(await limited.get("/auth/storage"))
    assert used["max"] == LIMIT and 25_000 < used["used"] < LIMIT
    details = full(await upload(limited, project, noise(2, 120)))
    assert details == {"used": used["used"], "max": LIMIT}
    # What is there already takes no more room, and can be read as before.
    assert (await upload(limited, project, first)).status_code == 201
    assert (await upload(limited, project, png())).status_code == 201


async def test_versions_and_new_projects_stop_and_saving_goes_on(limited):
    project = await new_project(limited)
    keep = f"/projects/{project}/snapshots"
    assert (await limited.post(keep, json={"label": "a"})).status_code == 201

    async def save(text: str) -> None:
        now = ok(await limited.get(f"/projects/{project}"))
        rows = [[text[i : i + 2000]] for i in range(0, len(text), 2000)]
        table = {"name": "Prices", "columns": ["A"], "rows": rows}
        body = {"base_revision": now["revision"], "document": now["document"] | {"data": table}}
        ok(await limited.put(f"/projects/{project}/document", json=body))

    import random

    words = random.Random(1).randbytes(40_000).hex()  # noqa: S311
    await save(words)
    full(await limited.post(keep, json={"label": "b"}))
    full(await limited.post("/projects", json={"name": "Another"}))
    await save(words[::-1])  # nobody loses work because of a limit
    assert len(ok(await limited.get(keep))) >= 1


async def test_two_uploads_side_by_side_do_not_share_the_last_place(limited):
    project = await new_project(limited)
    answers = await asyncio.gather(*(upload(limited, project, noise(n, 115)) for n in range(4)))
    assert sorted(r.status_code for r in answers) == [201, 402, 402, 402]
    assert ok(await limited.get("/auth/storage"))["used"] <= LIMIT


async def test_an_organisation_has_its_own_limit(limited):
    from tests.integration.biz import Actor

    ann = Actor(limited, ok(await limited.get("/auth/me"))["id"], "ann@example.com")
    org = await make_org(ann)
    space = await make_workspace(ann, org, "W")
    for n in range(4):
        await upload_resource(ann, org, noise(n), workspace_id=space)
    assert ok(await limited.get("/auth/storage"))["used"] < 1000

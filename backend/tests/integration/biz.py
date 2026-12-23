"""Helpers for the business-domain tests: actors, organisations, files."""

import io
from dataclasses import dataclass

import httpx
from PIL import Image

from app.services import queue
from tests.integration.conftest import CSRF, PASSWORD, make_client


@dataclass
class Actor:
    client: httpx.AsyncClient
    id: str
    email: str

    async def get(self, url, **kw):
        return await self.client.get(url, **kw)

    async def post(self, url, **kw):
        return await self.client.post(url, headers=CSRF, **kw)

    async def put(self, url, **kw):
        return await self.client.put(url, headers=CSRF, **kw)

    async def patch(self, url, **kw):
        return await self.client.patch(url, headers=CSRF, **kw)

    async def delete(self, url, **kw):
        return await self.client.delete(url, headers=CSRF, **kw)


def ok(response: httpx.Response, status: int = 200) -> dict:
    assert response.status_code == status, f"{response.status_code} {response.text}"
    return response.json() if response.content else {}


class People:
    """Factory for signed-in users; closes their clients at the end of the test."""

    def __init__(self, app) -> None:
        self.app = app
        self.clients: list[httpx.AsyncClient] = []

    def client(self) -> httpx.AsyncClient:
        client = make_client(self.app)
        self.clients.append(client)
        return client

    async def make(self, name: str) -> Actor:
        client = self.client()
        email = f"{name}@example.com"
        r = await client.post(
            "/auth/register", json={"email": email, "password": PASSWORD, "display_name": name}
        )
        return Actor(client, ok(r, 201)["user"]["id"], email)

    async def close(self) -> None:
        for client in self.clients:
            await client.aclose()


async def make_org(owner: Actor, name: str = "Acme") -> str:
    return ok(await owner.post("/orgs", json={"name": name, "kind": "agency"}), 201)["id"]


async def join(
    inviter: Actor, org: str, person: Actor, role: str, workspaces=(), level: str = "view"
) -> Actor:
    body = {
        "email": person.email,
        "role": role,
        "workspace_ids": list(workspaces),
        "workspace_level": level,
    }
    token = ok(await inviter.post(f"/orgs/{org}/invitations", json=body), 201)["token"]
    ok(await person.post("/invitations/accept", json={"token": token}))
    return person


async def make_workspace(owner: Actor, org: str, name: str, **extra) -> str:
    r = await owner.post(f"/orgs/{org}/workspaces", json={"name": name, **extra})
    return ok(r, 201)["id"]


async def make_project(actor: Actor, org: str, workspace: str, name: str = "Site") -> dict:
    r = await actor.post(f"/orgs/{org}/projects", json={"name": name, "workspace_id": workspace})
    return ok(r, 201)


def png(colour=(200, 10, 10), size=(8, 6)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, colour).save(out, "PNG")
    return out.getvalue()


def file_part(data: bytes, name: str = "a.png", mime: str = "application/octet-stream") -> dict:
    return {"file": (name, data, mime)}


async def upload_resource(actor: Actor, org: str, data: bytes | None = None, **fields) -> dict:
    r = await actor.post(f"/orgs/{org}/resources", files=file_part(data or png()), data=fields)
    return ok(r, 201)


def with_image(document: dict, asset: dict) -> dict:
    """The document with one image asset pointing at stored bytes."""
    document["assets"] = {
        "a_image0000001": {
            "id": "a_image0000001",
            "kind": "image",
            "name": "img",
            "storage": {
                "key": asset.get("key", "k"),
                "mime": asset["mime"],
                "bytes": asset["bytes"],
                "width": asset["width"],
                "height": asset["height"],
                "sha256": asset["sha256"],
            },
            "origin": "upload",
        }
    }
    return document


async def save(actor: Actor, project: dict, document: dict) -> httpx.Response:
    current = ok(await actor.get(f"/projects/{project['id']}"))
    return await actor.put(
        f"/projects/{project['id']}/document",
        json={"base_revision": current["revision"], "document": document},
    )


async def run_jobs(app) -> int:
    return await queue.drain(app.state.settings, app.state.session_factory)

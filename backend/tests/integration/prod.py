"""A studio with a client workspace, a client guest and a project, for the E3 tests."""

import hashlib
import html
import io
import json
import zipfile
from dataclasses import dataclass

from tests.integration.biz import (
    Actor,
    file_part,
    join,
    make_org,
    make_project,
    make_workspace,
    ok,
    png,
    save,
    upload_resource,
    with_image,
)


@dataclass
class Studio:
    org: str
    base: str
    client: str
    ws: str
    owner: Actor
    maker: Actor
    guest: Actor
    project: dict
    asset: dict


async def studio(people, name: str = "acme", colour=(10, 120, 200)) -> Studio:
    owner = await people.make(f"owner-{name}")
    org = await make_org(owner, name)
    base = f"/orgs/{org}"
    client = ok(await owner.post(f"{base}/clients", json={"name": f"{name} co"}), 201)["id"]
    ws = await make_workspace(owner, org, f"{name} ws", client_id=client)
    maker = await join(owner, org, await people.make(f"maker-{name}"), "creator", [ws], "edit")
    guest = await join(owner, org, await people.make(f"guest-{name}"), "guest", [ws], "comment")
    project = await make_project(owner, org, ws, "Spring campaign")
    asset = await upload_resource(owner, org, png(colour), workspace_id=ws)
    ok(await save(owner, project, with_image(project["document"], asset)))
    return Studio(org, base, client, ws, owner, maker, guest, project, asset)


async def make_job(s: Studio, **extra) -> dict:
    body = {"workspace_id": s.ws, "title": "Banner set", **extra}
    return ok(await s.owner.post(f"{s.base}/jobs", json=body), 201)


def view_zip(document: dict, files: dict | None = None, **page) -> bytes:
    """What the Studio draws for a client, in short: the words of every element on a page."""
    files = files or {}
    pages = []
    for page_id in document["pageOrder"]:
        found, waiting = [], [document["pages"][page_id]["rootId"]]
        while waiting:
            node = document["nodes"][waiting.pop()]
            found.append(node)
            waiting += reversed(node["children"])
        body = "".join(
            f'<p data-rune-id="{n["id"]}">{html.escape(str(n["props"].get("text", "")))}</p>'
            for n in found
        )
        pages.append(
            {
                "id": page_id,
                "name": document["pages"][page_id]["name"],
                "width": 1280,
                "height": 800,
                "fixed": False,
                "css": "p{color:#102030;}",
                "html": body + "".join(f'<img src="rune:{name}">' for name in files),
                **page,
            }
        )
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr("view.json", json.dumps({"pages": pages}))
        for name, data in files.items():
            archive.writestr(name, data)
    return out.getvalue()


async def upload_file(s: Studio, data: bytes, who: Actor | None = None) -> str:
    who = who or s.owner
    body = {"name": "file", "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    upload = ok(await who.post(f"{s.base}/uploads", json=body), 201)
    size = upload["part_bytes"]
    for n in range(upload["parts"]):
        url = f"{s.base}/uploads/{upload['id']}/parts/{n}"
        piece = data[n * size : (n + 1) * size]
        ok(await who.client.put(url, content=piece, headers={"X-Rune-CSRF": "1"}))
    return upload["id"]


async def send_view(s: Studio, data: bytes, who: Actor | None = None, **what):
    who = who or s.owner
    if not what:
        now = ok(await s.owner.get(f"/projects/{s.project['id']}"))
        what = {"project_id": now["id"], "revision": now["revision"]}
    body = {"upload_id": await upload_file(s, data, who), **what}
    return await who.post(f"{s.base}/reviews/views", json=body)


async def add_view(s: Studio, files: dict | None = None, **page) -> str:
    """For `view_id`: the project as it is now."""
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    return ok(await send_view(s, view_zip(document, files, **page)), 201)["id"]


async def make_review(s: Studio, **extra) -> dict:
    body = {"project_id": s.project["id"], "title": "Proof", **extra}
    return ok(await s.owner.post(f"{s.base}/reviews", json=body), 201)


async def make_delivery(s: Studio, review: str | None = None, **extra) -> tuple[str, dict]:
    body = {"workspace_id": s.ws, "title": "Final files", **extra}
    delivery = ok(await s.owner.post(f"{s.base}/deliveries", json=body), 201)["id"]
    fields = {"name": "Hero", "project_id": s.project["id"]}
    if review:
        fields["review_id"] = review
    item = ok(
        await s.owner.post(
            f"{s.base}/deliveries/{delivery}/items",
            files=file_part(png((1, 2, 3), (16, 9))),
            data=fields,
        ),
        201,
    )
    return delivery, item


async def edit_project(s: Studio, name: str) -> None:
    document = ok(await s.owner.get(f"/projects/{s.project['id']}"))["document"]
    next(iter(document["pages"].values()))["name"] = name
    ok(await save(s.owner, s.project, document))

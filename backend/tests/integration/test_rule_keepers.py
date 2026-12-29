"""Rules on objects that only chosen roles may change (settings.rulesBy)."""

import copy

import pytest

from tests.integration.biz import join, make_org, make_workspace, ok

pytestmark = pytest.mark.integration

HEADLINE = "n_claim0001"


def _with_rule(document: dict, least: str | None) -> dict:
    doc = copy.deepcopy(document)
    root = doc["pages"][doc["pageOrder"][0]]["rootId"]
    section = {
        "id": "n_section01",
        "type": "section",
        "parentId": root,
        "children": [HEADLINE],
        "props": {},
        "style": {"base": {}},
    }
    text = {
        "id": HEADLINE,
        "type": "text",
        "parentId": "n_section01",
        "children": [],
        "props": {"text": "Fresh"},
        "style": {"base": {}},
        "rules": {"lines": 2, "note": "Brand guide"},
    }
    doc["nodes"][root]["children"].append("n_section01")
    doc["nodes"] |= {"n_section01": section, HEADLINE: text}
    if least:
        doc["settings"]["rulesBy"] = least
    return doc


async def _save(who, project: str, revision: int, document: dict):
    body = {"base_revision": revision, "document": document}
    return await who.put(f"/projects/{project}/document", json=body)


async def test_only_the_chosen_roles_change_rules(people):
    owner, manager, creator = [await people.make(n) for n in ("owner", "manager", "creator")]
    org = await make_org(owner)
    space = await make_workspace(owner, org, "Brand")
    await join(owner, org, manager, "manager")
    await join(owner, org, creator, "creator")
    made = ok(
        await owner.post(f"/orgs/{org}/projects", json={"name": "Brand", "workspace_id": space}),
        201,
    )
    project = made["id"]
    kept = _with_rule(made["document"], "manager")
    saved = ok(await _save(owner, project, 1, kept))
    assert (saved["revision"], saved["role"]) == (2, "owner")
    assert ok(await creator.get(f"/projects/{project}"))["role"] == "creator"

    looser = copy.deepcopy(kept)
    looser["nodes"][HEADLINE]["rules"]["lines"] = 9
    without = copy.deepcopy(kept)
    del without["nodes"][HEADLINE]["rules"]
    gone = copy.deepcopy(kept)
    del gone["nodes"][HEADLINE]
    gone["nodes"]["n_section01"]["children"] = []
    for_all = copy.deepcopy(kept)
    del for_all["settings"]["rulesBy"]
    higher = copy.deepcopy(kept)
    higher["settings"]["rulesBy"] = "owner"
    for change in (looser, without, gone, for_all, higher):
        refused = await _save(creator, project, 2, change)
        assert (refused.status_code, refused.json()["error"]["code"]) == (403, "rules_kept")
    # Nobody hands them to a role above their own.
    assert (await _save(manager, project, 2, higher)).status_code == 403

    # Work within the rules is saved, also with more rules.
    words = copy.deepcopy(kept)
    words["nodes"][HEADLINE]["props"]["text"] = "Crisp"
    words["nodes"]["n_section01"]["rules"] = {"colors": ["#101217"]}
    assert ok(await _save(creator, project, 2, words))["role"] == "creator"
    # From an older version it is a conflict, whatever it says about the rules.
    assert (await _save(creator, project, 2, without)).status_code == 409
    assert ok(await _save(manager, project, 3, looser))["revision"] == 4


async def test_a_project_of_ones_own_has_no_roles(people):
    ann = await people.make("ann")
    made = ok(await ann.post("/projects", json={"name": "Mine"}), 201)
    kept = _with_rule(made["document"], "owner")
    saved = ok(await _save(ann, made["id"], 1, kept))
    assert saved["role"] is None
    assert ok(await _save(ann, made["id"], 2, made["document"]))["revision"] == 3
    assert ok(await ann.get(f"/projects/{made['id']}"))["role"] is None

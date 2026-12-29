import copy
import json
from pathlib import Path

from app.services.delivery_materials import material_line, materials_of

SAMPLE = json.loads(
    (Path(__file__).parents[2] / "app/contracts/minimal-document.example.json").read_text("utf-8")
)
PAGE = "p_example000001"
SHA = "a" * 64


def picture(ident: str, name: str, **more) -> dict:
    storage = {"key": "k", "mime": "image/png", "bytes": 1, "width": 1, "height": 1, "sha256": SHA}
    return {
        "id": ident,
        "kind": "image",
        "name": name,
        "storage": storage,
        "origin": "library",
    } | more


def design(*children: dict) -> dict:
    doc = copy.deepcopy(SAMPLE)
    doc["nodes"]["n_example000002"]["children"] = [c["id"] for c in children]
    for child in children:
        doc["nodes"][child["id"]] = {
            "parentId": "n_example000002",
            "children": [],
            "style": {"base": {}},
        } | child
    return doc


def named(doc: dict, *args) -> dict:
    return {(m["kind"], m["name"]): m for m in materials_of(doc, *args)}


def test_a_picture_carries_its_credit_and_an_uncredited_one_is_unknown():
    doc = design(
        {"id": "n_a", "type": "image", "props": {"assetId": "a_credited0001"}},
        {"id": "n_b", "type": "image", "props": {"assetId": "a_unknown00001"}},
    )
    credit = {
        "author": "Ada",
        "license": "CC BY 4.0",
        "sourceUrl": "https://example.org/sea",
        "retrieved": "2026-03-12",
    }
    doc["assets"] = {
        "a_credited0001": picture("a_credited0001", "Sea", credit=credit),
        "a_unknown00001": picture("a_unknown00001", "Snap", origin="upload"),
        "a_unused000001": picture("a_unused000001", "Not placed"),
    }
    found = named(doc, PAGE)
    assert found[("picture", "Sea")] == {
        "kind": "picture",
        "name": "Sea",
        "source": "https://example.org/sea",
        "author": "Ada",
        "licence": "CC BY 4.0",
        "date": "2026-03-12",
        "sha256": SHA,
        "origin": "library",
        "until": None,
    }
    snap = found[("picture", "Snap")]
    assert snap["licence"] is None and snap["author"] is None
    assert ("picture", "Not placed") not in found
    assert "licence: unknown" in material_line(snap)


def test_icons_fonts_and_the_picture_a_picture_was_made_from():
    doc = design(
        {"id": "n_a", "type": "icon", "props": {"assetId": "a_icon00000001"}},
        {"id": "n_b", "type": "image", "props": {"assetId": "a_edited000001"}},
        {"id": "n_c", "type": "text", "props": {"text": "Hello"}},
    )
    edit = {"source": "a_original0001", "adjust": {}}
    doc["assets"] = {
        "a_icon00000001": {"id": "a_icon00000001", "kind": "vector", "name": "Star"},
        "a_edited000001": picture("a_edited000001", "Brighter", edit=edit),
        "a_original0001": picture("a_original0001", "Original", credit={"license": "CC0"}),
    }
    found = named(doc, PAGE)
    assert found[("icon", "Star")]["sha256"] is None
    assert found[("picture", "Original")]["licence"] == "CC0"
    # Words without a typeface of their own are set in the body font.
    family = doc["dna"]["font"]["body"]["family"]
    assert found[("font", family)]["licence"] is None


def test_a_model_and_a_sound_of_a_composition_are_found_from_the_whole_project():
    doc = design()
    doc["assets"] = {
        "a_model0000001": {"id": "a_model0000001", "kind": "model", "name": "Chair"},
        "a_sound0000001": {"id": "a_sound0000001", "kind": "audio", "name": "Bell\nfake: line"},
    }
    layers = {"l1": {"props": {"assetId": "a_sound0000001"}}}
    doc["compositions"] = {"c_1": {"layers": layers}}
    doc["scenes"] = {"s_1": {"objects": {"o": {"assetId": "a_model0000001"}}}}
    found = named(doc)
    assert ("model", "Chair") in found
    assert ("sound", "Bell fake: line") in found
    assert not [k for k in named(doc, PAGE) if k[0] in ("model", "sound")]

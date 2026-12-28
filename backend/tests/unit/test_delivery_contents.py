import copy
import json
from pathlib import Path

from app.services.delivery_contents import changes, contents_of

SAMPLE = json.loads(
    (Path(__file__).parents[2] / "app/contracts/minimal-document.example.json").read_text("utf-8")
)
PAGE = "p_example000001"


def design() -> dict:
    doc = copy.deepcopy(SAMPLE)
    doc["nodes"]["n_example000002"]["children"] = ["n_price0000001"]
    doc["nodes"]["n_price0000001"] = {
        "id": "n_price0000001",
        "type": "text",
        "parentId": "n_example000002",
        "children": [],
        "props": {"text": "9.90"},
        "style": {"base": {"color": {"token": "color.accent"}, "background": "#ff0000"}},
    }
    return doc


def test_text_colour_token_and_typed_colour_are_contents():
    found = {(c["kind"], c["ref"]): c for c in contents_of(design(), PAGE)}
    assert found[("text", "n_price0000001:props:text")]["text"] == "9.90"
    assert found[("color", "color.accent")]["label"] == "#3D5AFE"
    assert any(kind == "color" and c["label"] == "#FF0000" for (kind, _), c in found.items())
    assert found[("color", "color.accent")]["places"] == [
        {"pageId": PAGE, "nodeId": "n_price0000001"}
    ]


def test_changes_say_what_differs_and_position_is_not_content():
    doc = design()
    sent = contents_of(doc, PAGE)
    doc["nodes"]["n_price0000001"]["style"]["base"]["width"] = 300
    doc["meta"]["updatedAt"] = "2027-01-01T00:00:00.000Z"
    assert changes(sent, contents_of(doc, PAGE)) == []

    doc["nodes"]["n_price0000001"]["props"]["text"] = "11.90"
    doc["dna"]["color"]["accent"]["value"] = "#000000"
    said = {
        (c["kind"], c["from_value"], c["to_value"]) for c in changes(sent, contents_of(doc, PAGE))
    }
    assert said == {("text", "9.90", "11.90"), ("color", "#3D5AFE", "#000000")}


def test_removed_things_and_other_pages():
    doc = design()
    sent = contents_of(doc, PAGE)
    doc["nodes"]["n_example000002"]["children"] = []
    assert ("text", "9.90", None) in {
        (c["kind"], c["from_value"], c["to_value"]) for c in changes(sent, contents_of(doc, PAGE))
    }
    # Another page is not part of this page's file.
    doc = design()
    doc["pages"]["p_other000001"] = {**doc["pages"][PAGE], "id": "p_other000001", "rootId": "x"}
    assert contents_of(doc, PAGE) == sent

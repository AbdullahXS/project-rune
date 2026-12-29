from app.services.changed_objects import belongs, changed
from tests.unit.test_delivery_contents import PAGE, design

HEAD, PRICE = "n_example000002", "n_price0000001"


def film(**layer) -> dict:
    base = {"start": 0, "end": 2, "type": "text", "props": {"text": "Sale"}}
    return {
        "k_1": {
            "id": "k_1",
            "name": "Spot",
            "width": 640,
            "height": 360,
            "fps": 25,
            "duration": 4,
            "background": "#000000",
            "layers": {
                "l_1": {"id": "l_1", "name": "Title", **base, **layer},
                "l_2": {"id": "l_2", "name": "End card", **base, "start": 2, "end": 4},
            },
        }
    }


def said(before: dict, after: dict) -> list[tuple]:
    return [(c["node_id"], c["change"], c["what"]) for c in changed(before, after)]


def test_the_same_design_saved_again_has_no_changes():
    doc = design()
    doc["meta"]["updatedAt"] = "2027-01-01T00:00:00.000Z"
    doc["nodes"][PRICE]["name"] = "Renamed in the layer list"
    assert changed(design(), doc) == []


def test_only_the_object_itself_is_named_with_what_differs():
    doc = design()
    doc["nodes"][PRICE]["props"]["text"] = "11.90"
    [one] = changed(design(), doc)
    assert (one["node_id"], one["what"]) == (PRICE, ["words"])
    assert (one["before"], one["after"]) == ("9.90", "11.90")
    assert HEAD in one["within"] and one["page_id"] == PAGE

    doc["nodes"][PRICE]["style"]["base"].update(marginTop=4, width=300)
    assert said(design(), doc) == [(PRICE, "changed", ["place", "size", "words"])]


def test_a_new_brand_colour_changes_what_uses_it():
    doc = design()
    doc["dna"]["color"]["accent"]["value"] = "#000000"
    assert (PRICE, "changed", ["colour"]) in said(design(), doc)


def test_of_a_group_that_comes_or_goes_only_the_group_is_named():
    doc = design()
    doc["nodes"][HEAD]["children"].append("n_group0000001")
    doc["nodes"]["n_group0000001"] = {
        "id": "n_group0000001",
        "type": "box",
        "parentId": HEAD,
        "children": ["n_inner0000001"],
        "props": {},
        "style": {"base": {}},
    }
    doc["nodes"]["n_inner0000001"] = {
        **doc["nodes"][PRICE],
        "id": "n_inner0000001",
        "parentId": "n_group0000001",
    }
    assert said(design(), doc) == [("n_group0000001", "added", [])]
    assert said(doc, design()) == [("n_group0000001", "removed", [])]


def test_layers_of_a_film():
    before, after = design(), design()
    before["compositions"], after["compositions"] = film(), film(props={"text": "Open house"})
    [one] = changed(before, after)
    assert (one["composition_id"], one["node_id"], one["label"]) == ("k_1", "l_1", "Title · Spot")
    assert (one["before"], one["after"], one["start_ms"], one["end_ms"]) == (
        "Sale",
        "Open house",
        0,
        2000,
    )
    at = {"composition_id": "k_1", "start_ms": 1500, "end_ms": None}
    assert belongs(one, at) and belongs(one, {**at, "start_ms": 1000, "end_ms": 3000})
    assert not belongs(one, {**at, "start_ms": 2500})
    assert not belongs(one, {**at, "composition_id": "k_2"})


def test_a_change_belongs_to_the_element_the_group_and_the_page_that_were_meant():
    doc = design()
    doc["nodes"][PRICE]["props"]["text"] = "11.90"
    [one] = changed(design(), doc)
    assert belongs(one, {"node_id": PRICE, "page_id": PAGE})
    assert belongs(one, {"node_id": HEAD, "page_id": PAGE})
    assert belongs(one, {"node_id": None, "page_id": PAGE})
    assert not belongs(one, {"node_id": "n_other", "page_id": PAGE})
    assert not belongs(one, {"node_id": None, "page_id": None})

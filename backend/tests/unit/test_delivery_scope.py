"""A file made from some pages or from one film contains only those."""

from app.services.delivery_contents import changes, contents_of
from app.services.delivery_materials import materials_of
from app.services.delivery_scope import Scope


def text(ident: str, words: str) -> dict:
    return {"id": ident, "type": "text", "props": {"text": words}, "style": {}, "children": []}


def layer(ident: str, kind: str, **props) -> dict:
    return {"id": ident, "type": kind, "props": props}


def design() -> dict:
    song = {"name": "Song", "kind": "audio", "storage": {"sha256": "a" * 64}}
    song["credit"] = {"license": "CC0"}
    return {
        "pages": {f"p{n}": {"rootId": f"n{n}"} for n in (1, 2, 3)},
        "pageOrder": ["p1", "p2", "p3"],
        "nodes": {f"n{n}": text(f"n{n}", f"Page {n}") for n in (1, 2, 3)},
        "assets": {"song": song},
        "dna": {},
        "compositions": {
            "c1": {
                "layers": {
                    "l1": layer("l1", "comp", compId="c2"),
                    "l2": layer("l2", "audio", assetId="song"),
                }
            },
            "c2": {"layers": {"l3": layer("l3", "text", text="Inside")}},
            "c3": {"layers": {"l4": layer("l4", "text", text="Another film")}},
        },
    }


def words(scope: Scope | str | None) -> list[str]:
    return [c["text"] for c in contents_of(design(), scope) if c["kind"] == "text"]


def test_what_a_file_shows():
    assert words(Scope(pages=("p1", "p3"))) == ["Page 1", "Page 3"]
    assert words("p2") == ["Page 2"]
    # A film shows what the films inside it show, and nothing of the others.
    assert words(Scope(film="c1")) == ["Inside"]
    assert words(None) == ["Page 1", "Page 2", "Page 3", "Inside", "Another film"]
    assert [m["name"] for m in materials_of(design(), Scope(film="c1"))] == ["Song"]
    assert materials_of(design(), Scope(pages=("p1",))) == []


def test_another_film_does_not_make_this_one_out_of_date():
    scope, now = Scope(film="c1"), design()
    sent = contents_of(now, scope)
    now["compositions"]["c3"]["layers"]["l4"]["props"]["text"] = "Different"
    now["nodes"]["n1"]["props"]["text"] = "Different"
    assert changes(sent, contents_of(now, scope)) == []
    now["compositions"]["c2"]["layers"]["l3"]["props"]["text"] = "New words"
    [change] = changes(sent, contents_of(now, scope))
    assert (change["from_value"], change["to_value"]) == ("Inside", "New words")


def test_the_recipe_says_what_it_was():
    assert Scope.of(None) == Scope()
    assert Scope.of({"pageId": "p1"}) == Scope(pages=("p1",))
    assert Scope.of({"pageIds": ["p1", "p2"]}) == Scope(pages=("p1", "p2"))
    assert Scope.of({"compositionId": "c1"}) == Scope(film="c1")
    doc = design()
    assert not Scope(pages=("p1", "gone")).gone(doc)
    assert Scope(pages=("gone",)).gone(doc) and Scope(film="gone").gone(doc)
    assert not Scope().gone(doc)


def test_films_that_show_each_other_come_to_an_end():
    doc = design()
    doc["compositions"]["c2"]["layers"]["l5"] = layer("l5", "comp", compId="c1")
    assert [c["text"] for c in contents_of(doc, Scope(film="c1")) if c["kind"] == "text"] == [
        "Inside"
    ]

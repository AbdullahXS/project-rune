"""Which files of a document a project keeps, and which a share link may hand out."""

from app.services.asset_service import document_shas

DOCUMENT = {
    "assets": {
        "a": {
            "storage": {"sha256": "shown"},
            "layers": {"sha256": "layers", "original": {"sha256": "original"}},
            "raw": {"sha256": "raw"},
        },
        "b": {"storage": {"sha256": "plain"}, "layers": "nonsense"},
        "c": None,
    }
}


def test_a_project_keeps_the_layers_and_the_original_of_a_picture() -> None:
    assert document_shas(DOCUMENT, sources=True) == {"shown", "layers", "original", "raw", "plain"}


def test_a_share_link_never_hands_out_what_a_picture_was_made_from() -> None:
    assert document_shas(DOCUMENT) == {"shown", "plain"}

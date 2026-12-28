import copy
import json
import time
from pathlib import Path

import pytest

from app.core.errors import AppError
from app.services.document_validation import (
    SCHEMA_PATH,
    TEMPLATE_PATH,
    default_document,
    ensure_valid_document,
    validate_document,
)

SOURCE_DIR = Path(__file__).resolve().parents[3] / "packages" / "document" / "schemas"


def _doc():
    return default_document("Test")


def _root_id(doc):
    return next(iter(doc["nodes"]))


def _add_link(doc, href):
    root = _root_id(doc)
    doc["nodes"][root]["children"].append("n_link00000001")
    doc["nodes"]["n_link00000001"] = {
        "id": "n_link00000001",
        "type": "link",
        "parentId": root,
        "children": [],
        "props": {"text": "x", "href": href},
        "style": {"base": {}},
    }


@pytest.mark.parametrize("copy_path", [SCHEMA_PATH, TEMPLATE_PATH], ids=lambda p: p.name)
def test_contract_copy_matches_source(copy_path):
    source = SOURCE_DIR / copy_path.name
    if not source.exists():
        pytest.skip("monorepo source not present (backend checked out alone)")
    assert copy_path.read_bytes() == source.read_bytes(), (
        f"backend/app/contracts/{copy_path.name} drifted from packages/document; re-copy it"
    )


def test_default_document_from_template():
    a, b = default_document("N", "ui"), default_document("N", "ui")
    assert a["id"] != b["id"] and a["id"].startswith("d_") and len(a["id"]) == 14
    assert a["meta"]["name"] == "N" and a["meta"]["kind"] == "ui"
    assert a["meta"]["createdAt"].endswith("Z") and a["meta"]["createdAt"] == a["meta"]["updatedAt"]
    assert validate_document(a) == []


def test_valid_default_document():
    assert validate_document(_doc()) == []


def test_valid_link_node():
    d = _doc()
    _add_link(d, "https://example.com")
    assert validate_document(d) == []


def test_wrong_format():
    d = _doc()
    d["format"] = "notrune"
    assert validate_document(d)


def test_javascript_href_rejected():
    d = _doc()
    _add_link(d, "javascript:alert(1)")
    assert validate_document(d)


def test_unknown_style_key_rejected():
    d = _doc()
    d["nodes"][_root_id(d)]["style"] = {"base": {"bogusProperty": 1}}
    assert validate_document(d)


def test_unsupported_schema_version():
    d = _doc()
    d["schemaVersion"] = 99
    issues = validate_document(d)
    assert issues and "schemaVersion" in issues[0]["path"]


def test_non_object():
    assert validate_document([1, 2])


def test_ensure_valid_raises_422_and_413():
    bad = copy.deepcopy(_doc())
    bad["format"] = "x"
    with pytest.raises(AppError) as e:
        ensure_valid_document(bad, 10_000_000)
    assert e.value.status_code == 422 and e.value.details
    with pytest.raises(AppError) as e2:
        ensure_valid_document(_doc(), 100)
    assert e2.value.status_code == 413
    assert ensure_valid_document(_doc(), 10_000_000) == 1


def test_link_with_a_line_break_rejected():
    # The editor's own rules end at the end of the text, not before a last line break.
    d = _doc()
    _add_link(d, "https://example.com\n")
    assert validate_document(d)


def test_far_too_deep_is_invalid_not_a_crash():
    d = _doc()
    deep: list = []
    for _ in range(900):
        deep = [deep]
    d["nodes"][_root_id(d)]["name"] = deep
    assert validate_document(d)


def test_a_large_design_is_checked_at_once():
    d = _doc()
    root = _root_id(d)
    for i in range(5000):
        key = f"n_{i:012d}"
        d["nodes"][key] = {
            "id": key,
            "type": "link",
            "parentId": root,
            "children": [],
            "props": {"text": "x", "href": "https://example.com"},
            "style": {"base": {}},
        }
    validate_document(d)  # Builds the check, which happens once.
    start = time.perf_counter()
    assert validate_document(d) == []
    # Takes about 10 ms. A minute before the check was compiled.
    assert time.perf_counter() - start < 1


def test_schema_file_is_json():
    assert json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))["$schema"].endswith("2020-12/schema")

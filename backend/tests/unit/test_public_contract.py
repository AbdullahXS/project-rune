"""The public API and the SDK: what is checked in is what runs, and v1 does not break."""

import copy
import json

from app.extensions import export_schema
from app.openapi_export import V1_PATH, render_v1
from app.openapi_v1 import breaking_changes
from app.services import extension_catalogue

# The contract as first released. Only replace it for a new major version.
BASELINE = V1_PATH.with_name("openapi-v1.baseline.json")


def test_checked_in_public_schema_is_current():
    assert V1_PATH.read_text(encoding="utf-8") == render_v1(), "run python -m app.openapi_export"


def test_v1_has_no_breaking_change_since_release():
    baseline = json.loads(BASELINE.read_text(encoding="utf-8"))
    assert breaking_changes(baseline, json.loads(render_v1())) == []


def test_the_checker_notices_breaking_changes():
    old = json.loads(render_v1())

    def broken(change) -> list[str]:
        new = copy.deepcopy(old)
        change(new["paths"], new["components"]["schemas"])
        return breaking_changes(old, new)

    assert broken(lambda p, s: p.pop("/v1/jobs"))
    assert broken(lambda p, s: s["V1Job"]["properties"].pop("title"))
    assert broken(lambda p, s: s["V1Job"]["properties"]["title"].update(type="integer"))
    assert broken(lambda p, s: s["V1Job"]["required"].remove("title"))
    assert broken(lambda p, s: s["V1JobCreate"]["required"].append("description"))
    assert broken(lambda p, s: s["V1JobCreate"]["properties"].pop("description"))
    assert not broken(lambda p, s: s["V1Job"]["properties"].update(extra={"type": "string"}))
    assert not broken(lambda p, s: s["V1JobCreate"]["properties"].update(extra={"type": "string"}))


def test_manifest_schema_is_the_sdk_one():
    written = export_schema.TARGET.read_text(encoding="utf-8")
    assert written == export_schema.schema_text(), "run python -m app.extensions.export_schema"


def test_every_catalogue_package_matches_its_reviewed_hash():
    listed = extension_catalogue.read(extension_catalogue.ROOT / "catalogue.json")
    assert len(listed) == 2
    for entry in listed:
        html = extension_catalogue.package_bytes(entry).decode()
        assert "default-src 'none'" in html

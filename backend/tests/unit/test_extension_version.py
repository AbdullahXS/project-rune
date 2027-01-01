"""Extensions are checked against the version of Rune people really have."""

import json
from pathlib import Path

from app.services.extension_catalogue import APP_VERSION
from app.services.semver import satisfies

REPOSITORY = Path(__file__).resolve().parents[3]


def test_extensions_are_compared_with_the_version_of_the_app() -> None:
    app = json.loads((REPOSITORY / "apps/desktop/src-tauri/tauri.conf.json").read_text("utf-8"))
    # What stands behind the dash, as in 0.5.0-beta.3, does not count for an extension.
    assert app["version"].split("-")[0] == APP_VERSION
    assert satisfies(APP_VERSION, f">={APP_VERSION} <1.0.0")

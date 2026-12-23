"""`python -m app.extensions.export_schema`: the manifest schema the SDK publishes."""

import json
from pathlib import Path

from app.schemas.extension import Manifest

TARGET = Path(__file__).resolve().parents[3] / "packages" / "extension-sdk" / "manifest.schema.json"


def schema_text() -> str:
    return json.dumps(Manifest.model_json_schema(), indent=2, sort_keys=True) + "\n"


if __name__ == "__main__":
    TARGET.write_text(schema_text(), encoding="utf-8", newline="\n")
    print(f"wrote {TARGET}")

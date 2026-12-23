"""Write the checked-in OpenAPI contract: `uv run python -m app.openapi_export`."""

import json
from pathlib import Path
from typing import Any

from app.core.config import Settings
from app.main import create_app
from app.openapi_reference import render as render_reference
from app.openapi_v1 import public_schema

OPENAPI_PATH = Path(__file__).resolve().parents[1] / "openapi.json"


V1_PATH = OPENAPI_PATH.with_name("openapi-v1.json")
REFERENCE_PATH = OPENAPI_PATH.parents[1] / "docs" / "developers" / "api-reference.md"


def _full() -> dict[str, Any]:
    return create_app(Settings(_env_file=None, app_env="test", jwt_secret="x" * 48)).openapi()


def _render(spec: dict[str, Any]) -> str:
    return json.dumps(spec, indent=2, sort_keys=True) + "\n"


def render_openapi() -> str:
    return _render(_full())


def render_v1() -> str:
    return _render(public_schema(_full()))


def main() -> None:
    for path, text in ((OPENAPI_PATH, render_openapi()), (V1_PATH, render_v1())):
        with path.open("w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        print(f"wrote {path}")
    with REFERENCE_PATH.open("w", encoding="utf-8", newline="\n") as f:
        f.write(render_reference(json.loads(render_v1())))
    print(f"wrote {REFERENCE_PATH}")


if __name__ == "__main__":
    main()

"""Write the checked-in OpenAPI contract: `uv run python -m app.openapi_export`."""

import json
from pathlib import Path
from typing import Any

from app.core.config import Settings
from app.main import create_app

OPENAPI_PATH = Path(__file__).resolve().parents[1] / "openapi.json"


def render_openapi() -> str:
    spec: dict[str, Any] = create_app(
        Settings(_env_file=None, app_env="test", jwt_secret="x" * 48)
    ).openapi()
    return json.dumps(spec, indent=2, sort_keys=True) + "\n"


def main() -> None:
    with OPENAPI_PATH.open("w", encoding="utf-8", newline="\n") as f:
        f.write(render_openapi())
    print(f"wrote {OPENAPI_PATH}")


if __name__ == "__main__":
    main()

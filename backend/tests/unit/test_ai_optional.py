"""ADR-0015: the backend must run with every AI setting absent and must not depend on AI SDKs."""

import os
import re
import sys
import tomllib
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app

BACKEND = Path(__file__).resolve().parents[2]
AI_ENV = re.compile(r"(^AI_|ANTHROPIC|OPENAI|RECRAFT|GEMINI|MISTRAL|COHERE|OLLAMA)", re.IGNORECASE)
AI_PACKAGES = {"anthropic", "openai", "google-generativeai", "google-genai", "mistralai", "cohere"}


def test_starts_and_serves_with_no_ai_environment(settings, monkeypatch) -> None:
    for key in list(os.environ):
        if AI_ENV.search(key):
            monkeypatch.delenv(key)
    with TestClient(create_app(settings)) as client:
        assert client.get("/health").status_code == 200


def test_no_ai_sdk_is_a_required_dependency() -> None:
    project = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    names = {
        re.split(r"[<>=!~\[; ]", dep, maxsplit=1)[0].lower() for dep in project["dependencies"]
    }
    assert not names & AI_PACKAGES, f"AI SDKs must stay optional: {names & AI_PACKAGES}"


def test_app_import_does_not_load_ai_sdks() -> None:
    loaded = AI_PACKAGES & {name.split(".")[0] for name in sys.modules}
    assert not loaded, f"AI SDKs imported at startup: {loaded}"

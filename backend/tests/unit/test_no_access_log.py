"""Share tokens and signed URLs are credentials; uvicorn's access log would write them down."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def test_every_entrypoint_turns_the_access_log_off() -> None:
    assert '"--no-access-log"' in (ROOT / "infrastructure/api.Dockerfile").read_text("utf-8")
    assert "access_log=False" in (ROOT / "backend/app/dev.py").read_text("utf-8")

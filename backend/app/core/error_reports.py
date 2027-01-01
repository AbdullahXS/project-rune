"""Tells an error service that the program failed (ADR-0052). Off unless ERROR_REPORT_DSN is set.

Speaks the envelope format that Sentry, GlitchTip and others accept. It says what kind of error it
was and where in the program, never the message, the values, the address or the person: those can
hold what somebody typed.
"""

import asyncio
import json
import time
import traceback
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from app.core import outbound
from app.core.logging import get_logger

_ROOT = Path(__file__).resolve().parents[2]
EVERY_SECONDS = 60.0  # the same error in the same place
MOST_AT_ONCE = 5


def endpoint(dsn: str) -> tuple[str, str]:
    """(address, public key). ValueError when it is not a DSN."""
    parts = urlsplit(dsn)
    path, _, project = parts.path.rpartition("/")
    if parts.scheme != "https" or not parts.username or not parts.hostname or not project:
        raise ValueError("ERROR_REPORT_DSN must look like https://key@host/project")
    host = parts.hostname + (f":{parts.port}" if parts.port else "")
    url = f"https://{host}{path}/api/{project}/envelope/"
    outbound.check_url(url)
    return url, parts.username


def _file(name: str) -> str:
    try:
        return Path(name).resolve().relative_to(_ROOT).as_posix()
    except ValueError:  # a library: which one is enough, not where this server keeps it
        return "/".join(Path(name).parts[-2:])


def describe(error: BaseException, route: str) -> dict[str, Any]:
    frames = [
        {"filename": _file(f.filename), "function": f.name, "lineno": f.lineno}
        for f in traceback.extract_tb(error.__traceback__)
    ]
    kind = f"{type(error).__module__}.{type(error).__qualname__}"
    return {
        "event_id": uuid.uuid4().hex,
        "timestamp": datetime.now(UTC).isoformat(),
        "platform": "python",
        "level": "error",
        "transaction": route,
        "exception": {"values": [{"type": kind, "stacktrace": {"frames": frames[-50:]}}]},
    }


class ErrorReports:
    def __init__(self, dsn: str | None) -> None:
        self.target = endpoint(dsn) if dsn else None
        self._told: dict[tuple[str, str, int], float] = {}
        self._running: set[asyncio.Task[None]] = set()

    def tell(self, error: BaseException, route: str) -> None:
        """Returns at once. A failing error service never becomes a second error."""
        if self.target is None or len(self._running) >= MOST_AT_ONCE:
            return
        event = describe(error, route)
        [value] = event["exception"]["values"]
        last = value["stacktrace"]["frames"][-1:]
        place = (
            (value["type"], last[0]["filename"], last[0]["lineno"] or 0) if last else ("", "", 0)
        )
        now = time.monotonic()
        if now - self._told.get(place, -EVERY_SECONDS) < EVERY_SECONDS:
            return
        if len(self._told) > 500:
            self._told.clear()
        self._told[place] = now
        task = asyncio.get_running_loop().create_task(self._send(event))
        self._running.add(task)
        task.add_done_callback(self._running.discard)

    async def _send(self, event: dict[str, Any]) -> None:
        assert self.target is not None  # noqa: S101  (tell() checked it)
        url, key = self.target
        lines = ({"event_id": event["event_id"]}, {"type": "event"}, event)
        try:
            await outbound.request(
                "POST",
                url,
                headers={
                    "Content-Type": "application/x-sentry-envelope",
                    "X-Sentry-Auth": "Sentry sentry_version=7, sentry_client=rune/1, "
                    f"sentry_key={key}",
                },
                content="\n".join(json.dumps(line) for line in lines).encode(),
            )
        except Exception as exc:
            get_logger().warning("error_report_failed", error_type=type(exc).__name__)

    async def finished(self) -> None:
        """For the end of the program, and for tests. Each report has its own time limit."""
        await asyncio.gather(*self._running)

"""Structured logging. JSON in prod/test, console in dev.

Never log passwords, tokens, cookies or document bodies. Log ids and sizes instead.
"""

import logging
import re
import sys
import traceback

import structlog

_SENSITIVE = {"password", "token", "access_token", "refresh_token", "authorization", "document"}


# A share token and a play ticket stand in the path, and whoever has one gets in. Found anywhere in
# a text, and also where somebody typed one "/" too many.
_SECRET_PATH = re.compile(r"/(share|play)/+[^/\s?#\"']+")


def safe_path(text: str) -> str:
    """The path without what opens a door. Every path that is written down goes through here."""
    return _SECRET_PATH.sub(r"/\1/[token]", text)


class _Cleaned(logging.Filter):
    """For what the web server and the event loop write themselves: no link, and of an error only
    where it happened and what kind it was."""

    def filter(self, record: logging.LogRecord) -> bool:
        text = safe_path(record.getMessage())
        error = record.exc_info[1] if record.exc_info else None
        if error is not None:
            text = f"{text.rstrip()}\n{_describe(error, set())}"
        record.msg, record.args, record.exc_info, record.exc_text = text, (), None, None
        return True


_cleaned = _Cleaned()


def _redact(_logger: object, _method: str, event_dict: dict) -> dict:
    for key in list(event_dict):
        if key.lower() in _SENSITIVE:
            event_dict[key] = "[redacted]"
    return event_dict


def _describe(error: BaseException, seen: set[int]) -> str:
    """Where it was raised and what kind it was. Never the message: a database or library
    message can quote the values that caused it."""
    seen.add(id(error))
    parts = []
    cause = error.__cause__ or (None if error.__suppress_context__ else error.__context__)
    if cause is not None and id(cause) not in seen:
        parts.append(_describe(cause, seen))
    if isinstance(error, BaseExceptionGroup):
        parts += [_describe(e, seen) for e in error.exceptions if id(e) not in seen]
    frames = "".join(traceback.format_tb(error.__traceback__))
    parts.append(f"{frames}{type(error).__module__}.{type(error).__qualname__}")
    return "\n".join(parts)


def _safe_traceback(_logger: object, _method: str, event_dict: dict) -> dict:
    info = event_dict.pop("exc_info", None)
    if info:
        if info is True:
            info = sys.exc_info()
        error = info if isinstance(info, BaseException) else info[1]
        if error is not None:
            event_dict["exception"] = _describe(error, set())
    return event_dict


def configure_logging(app_env: str) -> None:
    # Its own lines carry whole addresses, and with them what somebody searched for.
    for name in ("httpx", "httpcore"):
        logging.getLogger(name).setLevel(logging.WARNING)
    for name in ("uvicorn.error", "asyncio"):
        logging.getLogger(name).addFilter(_cleaned)  # added once, however often this is called
    processors: list = [
        structlog.contextvars.merge_contextvars,
        structlog.processors.add_log_level,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
        _redact,
        _safe_traceback,
    ]
    if app_env == "dev":
        renderer = structlog.dev.ConsoleRenderer()
    else:
        renderer = structlog.processors.JSONRenderer()
    structlog.configure(
        processors=[*processors, renderer],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
        logger_factory=structlog.PrintLoggerFactory(file=sys.stdout),
        cache_logger_on_first_use=False,
    )


def get_logger(name: str = "rune") -> structlog.stdlib.BoundLogger:
    return structlog.get_logger(name)

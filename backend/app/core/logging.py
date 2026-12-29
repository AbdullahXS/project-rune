"""Structured logging. JSON in prod/test, console in dev.

Never log passwords, tokens, cookies or document bodies. Log ids and sizes instead.
"""

import logging
import sys
import traceback

import structlog

_SENSITIVE = {"password", "token", "access_token", "refresh_token", "authorization", "document"}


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

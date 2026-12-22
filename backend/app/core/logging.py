"""Structured logging. JSON in prod/test, console in dev.

Never log passwords, tokens, cookies or document bodies. Log ids and sizes instead.
"""

import logging
import sys

import structlog

_SENSITIVE = {"password", "token", "access_token", "refresh_token", "authorization", "document"}


def _redact(_logger: object, _method: str, event_dict: dict) -> dict:
    for key in list(event_dict):
        if key.lower() in _SENSITIVE:
            event_dict[key] = "[redacted]"
    return event_dict


def configure_logging(app_env: str) -> None:
    processors: list = [
        structlog.contextvars.merge_contextvars,
        structlog.processors.add_log_level,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
        _redact,
    ]
    if app_env == "dev":
        renderer = structlog.dev.ConsoleRenderer()
    else:
        processors.append(structlog.processors.format_exc_info)
        renderer = structlog.processors.JSONRenderer()
    structlog.configure(
        processors=[*processors, renderer],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
        logger_factory=structlog.PrintLoggerFactory(file=sys.stdout),
        cache_logger_on_first_use=False,
    )


def get_logger(name: str = "rune") -> structlog.stdlib.BoundLogger:
    return structlog.get_logger(name)

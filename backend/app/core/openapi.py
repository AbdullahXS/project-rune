"""Stable OpenAPI operationIds and shared error responses (typed clients depend on these)."""

from typing import Any

from fastapi.routing import APIRoute

from app.schemas.common import ErrorEnvelope


def _singular(word: str) -> str:
    return word[:-1] if word.endswith("s") else word


def unique_id(route: APIRoute) -> str:
    """`<tag>_<name>` with the tag (or its singular) removed from the name: projects_list."""
    tag = route.tags[0] if route.tags else ""
    drop = {str(tag), _singular(str(tag))}
    parts = [p for p in route.name.split("_") if p not in drop]
    return "_".join([str(tag), *parts]) if tag else route.name


COMMON_ERRORS: dict[int | str, dict[str, Any]] = {
    422: {"model": ErrorEnvelope, "description": "Validation error"},
    429: {"model": ErrorEnvelope, "description": "Rate limited"},
}
AUTHED_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorEnvelope, "description": "Not authenticated"},
    **COMMON_ERRORS,
}

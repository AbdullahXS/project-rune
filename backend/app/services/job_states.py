"""The job state machine, in one place."""

from typing import Literal

Status = Literal[
    "backlog",
    "in_production",
    "in_review",
    "changes_requested",
    "approved",
    "delivered",
    "cancelled",
]
STATUSES: tuple[str, ...] = Status.__args__  # type: ignore[attr-defined]
OPEN_STATUSES = tuple(s for s in STATUSES if s not in ("delivered", "cancelled"))

# Moves a person may make.
MANUAL: dict[str, frozenset[str]] = {
    "backlog": frozenset({"in_production", "cancelled"}),
    "in_production": frozenset({"backlog", "in_review", "cancelled"}),
    "in_review": frozenset({"in_production", "changes_requested", "approved", "cancelled"}),
    "changes_requested": frozenset({"in_production", "in_review", "cancelled"}),
    "approved": frozenset({"in_review", "changes_requested", "delivered", "cancelled"}),
    "delivered": frozenset({"in_production"}),
    "cancelled": frozenset({"backlog"}),
}

# Moves made by review and delivery events: event -> (states it applies to, target).
EVENTS: dict[str, tuple[frozenset[str], str]] = {
    "review_opened": (
        frozenset({"backlog", "in_production", "changes_requested", "approved", "delivered"}),
        "in_review",
    ),
    "review_approved": (frozenset({"in_review"}), "approved"),
    "review_changes_requested": (frozenset({"in_review", "approved"}), "changes_requested"),
    "delivery_sent": (frozenset(s for s in STATUSES if s != "cancelled"), "delivered"),
}


def can_move(current: str, target: str) -> bool:
    return target in MANUAL[current]


def after_event(current: str, event: str) -> str | None:
    """The new status, or None when the event does not move a job in this state."""
    sources, target = EVENTS[event]
    return target if current in sources and current != target else None

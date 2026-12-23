from datetime import UTC, datetime

import pytest

from app.services import job_states, naming, recurrence

LEGAL = {
    "backlog": {"in_production", "cancelled"},
    "in_production": {"backlog", "in_review", "cancelled"},
    "in_review": {"in_production", "changes_requested", "approved", "cancelled"},
    "changes_requested": {"in_production", "in_review", "cancelled"},
    "approved": {"in_review", "changes_requested", "delivered", "cancelled"},
    "delivered": {"in_production"},
    "cancelled": {"backlog"},
}


@pytest.mark.parametrize("current", job_states.STATUSES)
@pytest.mark.parametrize("target", job_states.STATUSES)
def test_every_transition(current, target):
    assert job_states.can_move(current, target) is (target in LEGAL[current])


def test_events_never_revive_a_cancelled_job():
    for event in job_states.EVENTS:
        assert job_states.after_event("cancelled", event) is None
    assert job_states.after_event("backlog", "review_approved") is None
    assert job_states.after_event("in_review", "review_approved") == "approved"


def test_monthly_recurrence_clamps_and_keeps_local_time():
    anchor = datetime(2026, 1, 31, 9, 0)
    march = datetime(2026, 4, 15, tzinfo=UTC)
    last = recurrence.latest(anchor, "Europe/London", "monthly", march)
    assert (last.month, last.day) == (3, 31)
    assert recurrence.following(anchor, "Europe/London", "monthly", march).day == 30
    # 09:00 London is 08:00 UTC once the clocks change.
    assert last.astimezone(UTC).hour == 8


def test_pattern_and_component_safety():
    with pytest.raises(ValueError, match="allowed"):
        naming.check_pattern("{nope}")
    assert naming.safe_component("a/b\\c:d") == "a-b-c-d"
    assert naming.safe_component("NUL.txt").startswith("_")
    assert naming.safe_component("..") == "file"

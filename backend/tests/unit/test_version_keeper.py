import uuid
from datetime import UTC, datetime, timedelta

from app.services.version_keeper import MOST, due, outgrown

NOW = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)


def ago(**time) -> datetime:
    return NOW - timedelta(**time)


def test_a_version_after_ten_minutes_of_work_and_before_a_pause_ends():
    def is_due(updated, newest=None, created=ago(hours=9)):
        return due(revision=7, created=created, updated=updated, newest=newest, now=NOW)

    # Nine hours of work and no version yet.
    assert is_due(ago(seconds=5))
    assert not is_due(ago(seconds=5), created=ago(minutes=3))
    assert not is_due(ago(seconds=5), newest=(3, ago(minutes=9)))
    assert is_due(ago(seconds=5), newest=(3, ago(minutes=11)))
    # Left yesterday, four minutes after the last version.
    assert is_due(ago(hours=20), newest=(3, ago(hours=20, minutes=4)))
    # It is among the versions already.
    assert not is_due(ago(hours=20), newest=(7, ago(hours=20)))


def test_older_ones_are_thinned_out():
    times = [
        ago(minutes=20),
        ago(minutes=40),
        ago(days=3),
        ago(days=3, minutes=30),
        ago(days=4),
        ago(days=50),
        ago(days=50, hours=2),
        ago(days=70),
    ]
    versions = [(uuid.uuid4(), at) for at in times]
    dropped = outgrown(versions, NOW)
    assert [times[[v[0] for v in versions].index(i)] for i in dropped] == [times[3], times[6]]

    many = [(uuid.uuid4(), ago(minutes=n)) for n in range(MOST + 5)]
    assert outgrown(many, NOW) == [i for i, _ in many[MOST:]]

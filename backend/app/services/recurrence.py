"""Daily / weekly / monthly occurrences of a local wall-clock time in a time zone."""

import calendar
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

FREQUENCIES = ("daily", "weekly", "monthly")


def zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError) as exc:
        raise ValueError(f"unknown time zone: {name}") from exc


def nth(anchor: datetime, frequency: str, n: int) -> datetime:
    """The n-th local occurrence. Monthly keeps the anchor's day, clamped to the month's end."""
    if frequency == "daily":
        return anchor + timedelta(days=n)
    if frequency == "weekly":
        return anchor + timedelta(weeks=n)
    month = anchor.month - 1 + n
    year, month = anchor.year + month // 12, month % 12 + 1
    day = min(anchor.day, calendar.monthrange(year, month)[1])
    return anchor.replace(year=year, month=month, day=day)


def _instant(anchor: datetime, tz: str, frequency: str, n: int) -> datetime:
    return nth(anchor, frequency, n).replace(tzinfo=zone(tz)).astimezone(UTC)


def _last_index(anchor: datetime, tz: str, frequency: str, moment: datetime) -> int:
    """Index of the latest occurrence at or before `moment`; -1 if it precedes the anchor."""
    local = moment.astimezone(zone(tz)).replace(tzinfo=None)
    if frequency == "monthly":
        n = (local.year - anchor.year) * 12 + local.month - anchor.month
    else:
        n = (local - anchor).days // (1 if frequency == "daily" else 7)
    n = max(n + 1, -1)
    while n >= 0 and _instant(anchor, tz, frequency, n) > moment:
        n -= 1
    return n


def latest(anchor: datetime, tz: str, frequency: str, moment: datetime) -> datetime | None:
    n = _last_index(anchor, tz, frequency, moment)
    return None if n < 0 else _instant(anchor, tz, frequency, n)


def following(anchor: datetime, tz: str, frequency: str, moment: datetime) -> datetime:
    """The first occurrence strictly after `moment`."""
    return _instant(anchor, tz, frequency, _last_index(anchor, tz, frequency, moment) + 1)

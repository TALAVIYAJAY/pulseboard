"""
Timezone-safe clock & IST quiet-hours scheduler math.

Key guarantees:
- All scheduling math is performed explicitly in Asia/Kolkata (IST) regardless
  of whether the host OS / Vercel serverless container runs in UTC or local time.
- Database timestamps are stored as naive UTC datetimes.
- Reminders falling outside [quiet_hours_start_hour, quiet_hours_end_hour) IST
  are shifted forward to quiet_hours_start_hour IST (never skipped, never sent at night).
- Supports fast-forwarding simulated time via SystemConfig.clock_offset_seconds.
"""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .config import settings

IST = ZoneInfo(settings.DEFAULT_TIMEZONE)


def real_utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def get_simulated_now(offset_seconds: float = 0.0) -> datetime:
    """Return current simulated UTC time (naive)."""
    return real_utcnow() + timedelta(seconds=offset_seconds)


def to_ist(utc_dt: datetime) -> datetime:
    """Convert naive UTC datetime to timezone-aware IST datetime."""
    if utc_dt.tzinfo is None:
        utc_dt = utc_dt.replace(tzinfo=timezone.utc)
    return utc_dt.astimezone(IST)


def ist_to_naive_utc(ist_dt: datetime) -> datetime:
    """Convert IST-aware datetime to naive UTC datetime for DB storage."""
    if ist_dt.tzinfo is None:
        ist_dt = ist_dt.replace(tzinfo=IST)
    return ist_dt.astimezone(timezone.utc).replace(tzinfo=None)


def format_ist(utc_dt: datetime | None) -> str | None:
    if utc_dt is None:
        return None
    return to_ist(utc_dt).strftime("%d %b %Y, %I:%M %p IST")


def is_within_active_window(utc_dt: datetime, start_hour: int = 8, end_hour: int = 20) -> bool:
    """Return True if utc_dt falls within [start_hour:00, end_hour:00) IST."""
    local = to_ist(utc_dt)
    return start_hour <= local.hour < end_hour


def apply_quiet_hours(candidate_utc: datetime, start_hour: int = 8, end_hour: int = 20) -> tuple[datetime, bool]:
    """
    Ensure candidate_utc falls within allowed IST sending window [start_hour, end_hour).

    Returns (adjusted_naive_utc, was_shifted).
    Example (start=8, end=20):
      - 22:00 IST (10 PM) -> next day 08:00 IST (was_shifted=True)
      - 03:30 IST (3:30 AM) -> same day 08:00 IST (was_shifted=True)
      - 20:00 IST (8 PM exact) -> next day 08:00 IST (was_shifted=True)
      - 08:00 IST (8 AM exact) -> 08:00 IST unchanged (was_shifted=False)
      - 14:30 IST -> 14:30 IST unchanged (was_shifted=False)
    """
    local = to_ist(candidate_utc)

    if local.hour < start_hour:
        shifted = local.replace(hour=start_hour, minute=0, second=0, microsecond=0)
        return ist_to_naive_utc(shifted), True

    if local.hour >= end_hour:
        next_day = local + timedelta(days=1)
        shifted = next_day.replace(hour=start_hour, minute=0, second=0, microsecond=0)
        return ist_to_naive_utc(shifted), True

    return ist_to_naive_utc(local), False


def compute_next_reminder_time(
    base_utc: datetime,
    interval_hours: float,
    start_hour: int = 8,
    end_hour: int = 20,
) -> tuple[datetime, bool]:
    """Add interval_hours to base_utc and clamp to allowed IST window."""
    candidate = base_utc + timedelta(hours=interval_hours)
    return apply_quiet_hours(candidate, start_hour=start_hour, end_hour=end_hour)

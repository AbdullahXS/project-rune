import re
from pathlib import Path

from app.services import upload_service

CADDYFILE = Path(__file__).resolve().parents[3] / "infrastructure/Caddyfile"


def test_a_piece_fits_through_the_proxy() -> None:
    """Caddy counts in thousands: 8MB is 8,000,000 bytes."""
    found = re.search(r"request_body @other \{\s*max_size (\d+)MB", CADDYFILE.read_text("utf-8"))
    assert found is not None
    assert int(found[1]) * 1_000_000 > upload_service.PART_BYTES


def test_the_last_piece_may_be_short() -> None:
    size = upload_service.PART_BYTES
    assert [upload_service.parts_of(n) for n in (1, size, size + 1, 3 * size)] == [1, 1, 2, 3]

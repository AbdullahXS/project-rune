import re
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Protocol

_KEY = re.compile(
    r"^((orgs|users)/[0-9a-f-]{36}/[0-9a-f]{64}(\.thumb\.webp)?|parts/[0-9a-f-]{36}/\d{1,5}"
    r"|takeouts/[0-9a-f-]{36}\.zip)$"
)


def blob_key(*, org_id: uuid.UUID | None, user_id: uuid.UUID | None, sha256: str) -> str:
    """Content-addressed per tenant; nothing is shared across tenants (ADR-0016 item 7)."""
    prefix = f"orgs/{org_id}" if org_id else f"users/{user_id}"
    return f"{prefix}/{sha256}"


def part_key(upload_id: uuid.UUID, number: int) -> str:
    """One piece of a file that is still arriving."""
    return f"parts/{upload_id}/{number}"


def takeout_key(takeout_id: uuid.UUID) -> str:
    return f"takeouts/{takeout_id}.zip"


def check_key(key: str) -> str:
    """Keys are only ever built by us; this stops a traversal bug from reaching the disk."""
    if not _KEY.match(key):
        raise ValueError("invalid storage key")
    return key


def content_disposition(filename: str, attachment: bool) -> str:
    from urllib.parse import quote

    kind = "attachment" if attachment else "inline"
    return f"{kind}; filename*=UTF-8''{quote(filename or 'file', safe='')}"


class Storage(Protocol):
    kind: str

    async def put(self, key: str, data: bytes, mime: str) -> None: ...

    async def put_file(self, key: str, source: Path, mime: str) -> None:
        """Store a file from disk without reading it into memory."""
        ...

    async def get(self, key: str) -> bytes: ...

    def stream(self, key: str, start: int = 0, end: int | None = None) -> AsyncIterator[bytes]:
        """Chunks of a stored object, for large downloads. `end` is the last byte wanted."""
        ...

    async def delete(self, key: str) -> None: ...

    async def signed_url(
        self, key: str, *, mime: str, filename: str, attachment: bool, ttl: int
    ) -> str:
        """An expiring URL that needs no session."""
        ...

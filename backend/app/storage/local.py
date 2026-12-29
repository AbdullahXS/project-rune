import asyncio
import hashlib
import hmac
import os
import shutil
import time
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from urllib.parse import urlencode

from app.core.config import Settings
from app.core.crypto import derive_key
from app.storage.base import check_key

CHUNK = 256 * 1024


class LocalStorage:
    kind = "local"

    def __init__(self, settings: Settings) -> None:
        self.root = (settings.storage_dir or settings.var_dir / "storage").resolve()
        self._key = derive_key(settings, "signed-url")

    def _path(self, key: str) -> Path:
        return self.root / check_key(key)

    def _write(self, key: str, data: bytes) -> None:
        path = self._path(key)
        if path.is_file():  # content-addressed: an existing key already holds these bytes
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
        temp.write_bytes(data)
        try:
            os.replace(temp, path)
        except PermissionError:  # Windows: another writer won the same rename
            temp.unlink(missing_ok=True)
            if not path.is_file():
                raise

    async def put(self, key: str, data: bytes, mime: str) -> None:
        await asyncio.to_thread(self._write, key, data)

    def _copy(self, key: str, source: Path) -> None:
        path = self._path(key)
        if path.is_file():
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
        shutil.copyfile(source, temp)
        os.replace(temp, path)

    async def put_file(self, key: str, source: Path, mime: str) -> None:
        await asyncio.to_thread(self._copy, key, source)

    async def stream(
        self, key: str, start: int = 0, end: int | None = None
    ) -> AsyncIterator[bytes]:
        handle = await asyncio.to_thread(self._path(key).open, "rb")
        try:
            await asyncio.to_thread(handle.seek, start)
            left = None if end is None else end - start + 1
            while chunk := await asyncio.to_thread(
                handle.read, CHUNK if left is None else min(CHUNK, left)
            ):
                yield chunk
                left = None if left is None else left - len(chunk)
        finally:
            handle.close()

    async def size(self, key: str) -> int | None:
        def look() -> int | None:
            path = self._path(key)
            return path.stat().st_size if path.is_file() else None

        return await asyncio.to_thread(look)

    async def get(self, key: str) -> bytes:
        return await asyncio.to_thread(self._path(key).read_bytes)

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(self._path(key).unlink, True)

    def _sign(self, key: str, mime: str, filename: str, attachment: bool, expires: int) -> str:
        message = "\n".join([key, mime, filename, str(int(attachment)), str(expires)])
        return hmac.new(self._key, message.encode(), hashlib.sha256).hexdigest()

    async def signed_url(
        self, key: str, *, mime: str, filename: str, attachment: bool, ttl: int
    ) -> str:
        """A path on the API origin, served by GET /files/{key}."""
        expires = int(time.time()) + ttl
        query = {
            "mime": mime,
            "name": filename,
            "dl": int(attachment),
            "exp": expires,
            "sig": self._sign(check_key(key), mime, filename, attachment, expires),
        }
        return f"/files/{key}?{urlencode(query)}"

    def verify(
        self, key: str, mime: str, filename: str, attachment: bool, expires: int, sig: str
    ) -> bool:
        expected = self._sign(key, mime, filename, attachment, expires)
        return hmac.compare_digest(expected.encode(), sig.encode()) and expires > time.time()

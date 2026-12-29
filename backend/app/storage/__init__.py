"""Object storage behind a small protocol: local disk (default) or S3-compatible."""

from app.core.config import Settings
from app.storage.base import Storage, blob_key, part_key, takeout_key
from app.storage.local import LocalStorage

__all__ = ["LocalStorage", "Storage", "blob_key", "create_storage", "part_key", "takeout_key"]


def create_storage(settings: Settings) -> Storage:
    if settings.storage_backend == "s3":
        from app.storage.s3 import S3Storage

        return S3Storage(settings)
    return LocalStorage(settings)

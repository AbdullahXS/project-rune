"""The curated catalogue: only what a reviewed file in this repository lists, with the hash of
the package. `killed` in that file, or DISABLED_EXTENSIONS, switches one off everywhere."""

import functools
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

from app.core.config import Settings
from app.schemas.extension import Manifest

ROOT = Path(__file__).resolve().parents[1] / "extensions"
# The version of the app, without what stands behind the dash.
APP_VERSION = "0.5.0"


@dataclass(frozen=True)
class Entry:
    manifest: Manifest
    package: str  # file name under packages/
    sha256: str
    killed: bool


def package_bytes(entry: Entry) -> bytes:
    """Refuses a package that does not match its reviewed hash."""
    data = (ROOT / "packages" / entry.package).read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(data).hexdigest() != entry.sha256:
        raise ValueError(f"package {entry.package} does not match the catalogue hash")
    return data


def read(path: Path) -> list[Entry]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    return [
        Entry(
            Manifest.model_validate(item["manifest"]),
            item["package"],
            item["sha256"],
            bool(item.get("killed")),
        )
        for item in raw["extensions"]
    ]


@functools.lru_cache(maxsize=1)
def _entries() -> list[Entry]:
    return read(ROOT / "catalogue.json")


def entries(settings: Settings) -> list[Entry]:
    """Every entry that is switched on."""
    off = {e.strip() for e in settings.disabled_extensions.split(",") if e.strip()}
    return [e for e in _entries() if not e.killed and e.manifest.identifier not in off]


def available(settings: Settings, identifier: str, version: str | None = None) -> Entry | None:
    found = [
        e
        for e in entries(settings)
        if e.manifest.identifier == identifier and version in (None, e.manifest.version)
    ]
    return found[-1] if found else None  # listed oldest first

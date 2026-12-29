"""Delivery file names and folders. Everything here ends up inside an archive on someone's
machine, so every component is made safe for Windows, macOS and Linux."""

import re
import unicodedata

DEFAULT_PATTERN = "{client}_{project}_{name}_{width}x{height}_v{n}.{ext}"
FIELDS = ("client", "project", "name", "width", "height", "n", "ext", "format")
_PLACEHOLDER = re.compile(r"\{([^{}]*)\}")
_UNSAFE = re.compile(r'[<>:"/\\|?*\x00-\x1f\x7f]+')
_RESERVED = re.compile(r"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", re.IGNORECASE)
MAX_COMPONENT = 100


def check_pattern(pattern: str) -> str:
    """Raises ValueError for unknown placeholders or stray braces."""
    unknown = [f for f in _PLACEHOLDER.findall(pattern) if f not in FIELDS]
    if unknown or re.search(r"[{}]", _PLACEHOLDER.sub("", pattern)):
        raise ValueError(f"allowed placeholders: {', '.join('{' + f + '}' for f in FIELDS)}")
    return pattern


def safe_component(value: str, fallback: str = "file") -> str:
    value = unicodedata.normalize("NFC", value)
    value = "".join(c for c in value if unicodedata.category(c)[0] != "C")
    value = _UNSAFE.sub("-", value).strip(" .")[:MAX_COMPONENT].strip(" .")
    if _RESERVED.match(value):
        value = f"_{value}"
    return value or fallback


def _fill(pattern: str, values: dict[str, str]) -> str:
    return _PLACEHOLDER.sub(lambda m: values.get(m.group(1), ""), pattern)


def file_name(pattern: str, values: dict[str, str], ext: str, n: int) -> str:
    if not (values.get("width") and values.get("height")):
        pattern = pattern.replace("{width}x{height}", "")
    stem = pattern.removesuffix(".{ext}")
    filled = {k: safe_component(v, "") for k, v in values.items()}
    stem = _fill(stem, {**filled, "n": str(n), "ext": ext})
    stem = re.sub(r"([_\- ])[_\- ]*(?=[_\- ])", "", stem).strip("_- .")
    return f"{safe_component(stem[: MAX_COMPONENT - len(ext) - 8])}.{ext}"


def folder_path(pattern: str, values: dict[str, str]) -> str:
    filled = {k: safe_component(v, "") for k, v in values.items()}
    parts = [safe_component(_fill(part, filled), "") for part in pattern.split("/")]
    return "/".join(p for p in parts if p and p not in (".", ".."))[:300]


def unique_path(
    folder_pattern: str,
    pattern: str,
    values: dict[str, str],
    ext: str,
    taken: set[str],
    start: int = 1,
) -> str:
    """Collisions raise the version number (or append -2, -3 ...). Case-insensitive."""
    folder = folder_path(folder_pattern, {**values, "ext": ext})
    n = start
    while True:
        name = file_name(pattern, values, ext, n)
        if "{n}" not in pattern and n > 1:
            name = f"{name.removesuffix('.' + ext)}-{n}.{ext}"
        path = f"{folder}/{name}" if folder else name
        if path.casefold() not in taken:
            taken.add(path.casefold())
            return path
        n += 1

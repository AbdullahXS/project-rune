"""Upload pipeline: sniff the bytes, sanitise, measure, thumbnail. Uploads are hostile.

The client's filename, extension and Content-Type are never consulted.
"""

import hashlib
import io
import json
import re
import warnings
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

from defusedxml import ElementTree
from PIL import Image, ImageOps, ImageSequence

from app.core.errors import AppError

MAX_PIXELS = 40_000_000
MAX_DIMENSION = 20_000  # matches the document contract
MAX_FRAMES = 300
MAX_ANIMATION_PIXELS = 100_000_000
THUMB_SIZE = (320, 320)
PREVIEW_SIZE = (1200, 1200)

# Safe to render inline from the API origin; everything else is forced to download.
INLINE_MIMES = frozenset(
    {
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/avif",
        "image/gif",
        "font/woff",
        "font/woff2",
        "font/ttf",
        "font/otf",
    }
)
_RASTER_FORMATS = {
    "image/png": "PNG",
    "image/jpeg": "JPEG",
    "image/webp": "WEBP",
    "image/avif": "AVIF",
    "image/gif": "GIF",
}

SVG_NS = "http://www.w3.org/2000/svg"
XHTML_NS = "http://www.w3.org/1999/xhtml"
_BANNED_ELEMENTS = frozenset(
    {
        "script",
        "foreignobject",
        "iframe",
        "embed",
        "object",
        "audio",
        "video",
        "handler",
        "listener",
    }
)
_SAFE_DATA_URI = re.compile(r"^data:image/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]*$")
_CSS_URL = re.compile(r"url\s*\(\s*(['\"]?)\s*(.)", re.IGNORECASE)


ZIP = b"PK\x03\x04"
RUNE = "application/vnd.rune+zip"  # a project
RUNE_LIBRARY = "application/vnd.rune.library+zip"  # somebody's own templates, presets and kits
RUNE_ARCHIVES = (RUNE, RUNE_LIBRARY)
MAX_ENTRIES = 20_000
MAX_DIRECTORY_BYTES = 8 * 1024 * 1024
MAX_MANIFEST_BYTES = 64 * 1024  # as in the Studio
# Well packed text shrinks to a fortieth; what claims to grow more than this was made to do harm.
MAX_UNPACK_RATIO = 200
MIN_UNPACKED = 64 * 1024 * 1024

# What kind of library item a file is, where its type does not say so by itself.
_KINDS = {
    "application/pdf": "document",
    "model/gltf-binary": "model",
    "application/x-rune-mesh": "model",
    "image/vnd.radiance": "light",
    "image/x-exr": "light",
    "application/x-cube": "look",
    RUNE: "template",
}
# Pictures no browser shows: stored as sent.
_PRINT_PICTURES = ("image/tiff", "image/bmp", "image/x-icon", "image/vnd.adobe.photoshop")


@dataclass(frozen=True)
class ProcessedFile:
    data: bytes
    mime: str
    sha256: str
    width: int | None = None
    height: int | None = None
    thumbnail: bytes | None = None
    # A large file stays on disk: `data` is empty then.
    path: Path | None = None
    size: int = -1

    @property
    def bytes(self) -> int:
        return len(self.data) if self.path is None else self.size

    @property
    def kind(self) -> str:
        if self.mime in _KINDS:
            return _KINDS[self.mime]
        if self.mime.startswith(("video/", "audio/")):
            return self.mime.partition("/")[0]
        if self.mime in _PRINT_PICTURES:
            return "other"
        if self.mime == "image/svg+xml":
            return "vector"
        if self.mime.startswith("image/"):
            return "image"
        if self.mime.startswith("font/"):
            return "font"
        return "other"


def _reject(code: str, message: str, status: int = 422) -> AppError:
    return AppError(status, code, message)


def sniff(data: bytes) -> str | None:
    """MIME from magic bytes, restricted to the allow-list."""
    head = data[:16]
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head[4:8] == b"ftyp" and head[8:12] in (b"avif", b"avis"):
        return "image/avif"
    if head.startswith(b"wOF2"):
        return "font/woff2"
    if head.startswith(b"wOFF"):
        return "font/woff"
    if head.startswith((b"\x00\x01\x00\x00", b"true")):
        return "font/ttf"
    if head.startswith(b"OTTO"):
        return "font/otf"
    if head.startswith(b"%PDF-"):
        return "application/pdf"
    start = data[:4096].lstrip(b"\xef\xbb\xbf \t\r\n")
    if start.startswith(b"<") and b"<svg" in data[:65536]:
        return "image/svg+xml"
    return None


def _check_css(value: str) -> None:
    lowered = value.lower()
    # A backslash could hide any keyword behind CSS escapes.
    if "\\" in value or "@import" in lowered or "expression(" in lowered:
        raise _reject("unsafe_svg", "SVG contains unsafe CSS")
    if "javascript:" in lowered or "image-set(" in lowered or "src(" in lowered:
        raise _reject("unsafe_svg", "SVG contains unsafe CSS")
    for match in _CSS_URL.finditer(value):
        if match.group(2) != "#":
            raise _reject("unsafe_svg", "SVG references an external resource")


def check_svg(data: bytes) -> None:
    """Reject (rather than rewrite) anything active or external."""
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise _reject("unsafe_svg", "SVG must be UTF-8") from exc
    lowered = text.lower()
    if "<!doctype" in lowered or "<!entity" in lowered or "<?xml-stylesheet" in lowered:
        raise _reject("unsafe_svg", "SVG must not contain a DOCTYPE or stylesheet instruction")
    try:
        root = ElementTree.fromstring(
            text.encode("utf-8"), forbid_dtd=True, forbid_entities=True, forbid_external=True
        )
    except Exception as exc:  # any parser failure means "not an SVG we accept"
        raise _reject("invalid_svg", "SVG could not be parsed") from exc
    if root.tag != f"{{{SVG_NS}}}svg":
        raise _reject("invalid_svg", "Root element is not an SVG")
    for element in root.iter():
        namespace, _, local = element.tag.rpartition("}")
        local = local.lower()
        if local in _BANNED_ELEMENTS or namespace.lstrip("{") == XHTML_NS:
            raise _reject("unsafe_svg", f"SVG element <{local}> is not allowed")
        if local == "style":
            _check_css("".join(element.itertext()))
        for name, value in element.attrib.items():
            attr = name.rpartition("}")[2].lower()
            if attr.startswith("on"):
                raise _reject("unsafe_svg", "SVG event handlers are not allowed")
            if attr in ("href", "src"):
                target = value.strip()
                if not (target.startswith("#") or _SAFE_DATA_URI.match(target)):
                    raise _reject("unsafe_svg", "SVG references an external resource")
            elif attr == "attributename":
                animated = value.strip().lower().rpartition(":")[2]
                if animated == "href" or animated.startswith("on"):
                    raise _reject("unsafe_svg", "SVG animates an unsafe attribute")
            elif attr == "base":
                raise _reject("unsafe_svg", "xml:base is not allowed")
            else:
                _check_css(value)


def _check_size(width: int, height: int) -> None:
    if width > MAX_DIMENSION or height > MAX_DIMENSION or width * height > MAX_PIXELS:
        raise _reject("image_too_large", "Image dimensions are too large")


def _save_raster(image: Image.Image, fmt: str) -> tuple[bytes, int, int, Image.Image]:
    """Re-encode from pixels only, which drops EXIF, XMP, comments and trailing bytes."""
    keep = {k: image.info[k] for k in ("transparency", "duration", "loop") if k in image.info}
    icc = image.info.get("icc_profile")
    params: dict[str, object] = {"format": fmt}
    if icc:
        params["icc_profile"] = icc  # colour fidelity, not personal metadata
    frames = getattr(image, "n_frames", 1)
    if frames > 1 and fmt in ("PNG", "WEBP", "GIF"):
        if frames > MAX_FRAMES or frames * image.width * image.height > MAX_ANIMATION_PIXELS:
            raise _reject("image_too_large", "Animation is too large")
        copies, durations = [], []
        for frame in ImageSequence.Iterator(image):
            frame.load()
            durations.append(frame.info.get("duration", 100))
            copy = frame.convert("RGBA")
            copy.info = {}
            copies.append(copy)
        first = copies[0]
        params.update(
            save_all=True,
            append_images=copies[1:],
            duration=durations,
            loop=keep.get("loop", 0),
        )
        if fmt == "GIF":
            params["disposal"] = 2
    else:
        first = ImageOps.exif_transpose(image)
        first.info = {k: keep[k] for k in ("transparency",) if k in keep}
        if fmt == "JPEG":
            if first.mode not in ("RGB", "L", "CMYK"):
                first = first.convert("RGB")
            params["quality"] = 90
        elif fmt in ("WEBP", "AVIF"):
            params["quality"] = 90
    out = io.BytesIO()
    first.save(out, **params)
    return out.getvalue(), first.width, first.height, first


def preview_of(file: ProcessedFile) -> ProcessedFile | None:
    """A picture small enough to look at on a page, and too small to be taken for the file."""
    if file.mime not in _RASTER_FORMATS or not file.data:
        return None
    with Image.open(io.BytesIO(file.data), formats=[_RASTER_FORMATS[file.mime]]) as image:
        first = ImageOps.exif_transpose(image)
        first = first.convert("RGBA" if first.has_transparency_data else "RGB")
        first.thumbnail(PREVIEW_SIZE)
        out = io.BytesIO()
        first.save(out, format="WEBP", quality=80)
    data = out.getvalue()
    return ProcessedFile(data, "image/webp", _sha(data), first.width, first.height)


def _raster(data: bytes, mime: str, *, as_sent: bool = False) -> ProcessedFile:
    fmt = _RASTER_FORMATS[mime]
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data), formats=[fmt]) as image:
                _check_size(*image.size)  # header only: before any pixel is decoded
                clean, width, height, first = _save_raster(image, fmt)
                thumb = first.copy()
    except AppError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise _reject("image_too_large", "Image dimensions are too large") from exc
    except Exception as exc:  # corrupt or truncated input, whatever the codec raises
        raise _reject("invalid_image", "Image could not be decoded") from exc
    if thumb.mode not in ("RGB", "RGBA"):
        thumb = thumb.convert("RGBA")
    thumb.thumbnail(THUMB_SIZE)
    out = io.BytesIO()
    thumb.save(out, format="WEBP", quality=80)
    kept = data if as_sent else clean
    return ProcessedFile(kept, mime, _sha(kept), width, height, out.getvalue())


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class _Bounded:
    """A file for `ZipFile`, which reads the directory of an archive in one piece, however large
    the archive says it is."""

    def __init__(self, file: BinaryIO) -> None:
        self._file = file
        self.seek, self.tell, self.seekable = file.seek, file.tell, file.seekable

    def read(self, size: int = -1) -> bytes:
        most = MAX_DIRECTORY_BYTES + 1
        data = self._file.read(most if size < 0 else min(size, most))
        if len(data) == most:
            raise _reject("invalid_archive", "The archive holds too many files")
        return data


def _directory(archive: zipfile.ZipFile, size: int) -> set[str]:
    """The names in an archive whose own account of itself adds up."""
    entries = archive.infolist()
    if len(entries) > MAX_ENTRIES:
        raise _reject("invalid_archive", "The archive holds too many files")
    unpacked = sum(e.file_size for e in entries)
    if unpacked > max(MAX_UNPACK_RATIO * size, MIN_UNPACKED):
        raise _reject("invalid_archive", "The archive would unpack to far more than it is")
    return {e.filename for e in entries}


def _rune_format(archive: zipfile.ZipFile, names: set[str]) -> str | None:
    """What a file of Rune says it is. Nothing but the manifest is unpacked, and that in part."""
    if "manifest.json" not in names:
        return None
    # The other methods unpack as much as they like, whatever is asked of them.
    if archive.getinfo("manifest.json").compress_type not in (
        zipfile.ZIP_STORED,
        zipfile.ZIP_DEFLATED,
    ):
        return None
    with archive.open("manifest.json") as entry:
        text = entry.read(MAX_MANIFEST_BYTES + 1)
    if len(text) > MAX_MANIFEST_BYTES:
        return None
    try:
        manifest = json.loads(text)
    except (ValueError, RecursionError):
        return None
    found = manifest.get("format") if isinstance(manifest, dict) else None
    if found == "rune-package" and "document.json" in names:
        return RUNE
    return RUNE_LIBRARY if found == "rune-library" else None


def _sniff_archive(source: bytes | Path) -> str:
    """Only the directory and the manifest are read; an archive is never unpacked here."""
    size = len(source) if isinstance(source, bytes) else source.stat().st_size
    try:
        with (
            io.BytesIO(source) if isinstance(source, bytes) else source.open("rb") as file,
            zipfile.ZipFile(_Bounded(file)) as archive,  # type: ignore[arg-type]
        ):
            names = _directory(archive, size)
            rune = _rune_format(archive, names)
    except (
        zipfile.BadZipFile, zlib.error, EOFError, ValueError, OSError, RuntimeError,
    ) as exc:  # fmt: skip
        raise _reject("invalid_archive", "The archive is damaged") from exc
    if rune is not None:
        return rune
    office = "application/vnd.openxmlformats-officedocument."
    if "[Content_Types].xml" in names:
        for member, kind in (
            ("ppt/presentation.xml", "presentationml.presentation"),
            ("word/document.xml", "wordprocessingml.document"),
            ("xl/workbook.xml", "spreadsheetml.sheet"),
        ):
            if member in names:
                return office + kind
    return "application/zip"


# Plain text is recognised by its name, once it is known to be nothing but text.
_TEXT_TYPES = {
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".csv": "text/csv",
    ".json": "application/json",
    ".srt": "application/x-subrip",
    ".vtt": "text/vtt",
    ".eml": "message/rfc822",
}


def _sniff_text(head: bytes, filename: str) -> str | None:
    wanted = _TEXT_TYPES.get(Path(filename.lower()).suffix)
    if wanted is None or b"\x00" in head:
        return None
    try:
        head.decode("utf-8")
    except UnicodeDecodeError as exc:
        if exc.start < len(head) - 3:  # not merely cut in the middle of a letter
            return None
    return wanted


def sniff_deliverable(data: bytes, filename: str, path: Path | None = None) -> str | None:
    """Extra formats allowed only as delivery items; always served as attachments. For a file on
    disk `data` is its beginning."""
    if data.startswith(b"PK\x03\x04"):
        return _sniff_archive(path or data)
    if data.startswith((b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+")):
        return "image/tiff"
    if data.startswith(b"\x00\x00\x01\x00"):
        return "image/x-icon"
    if data.startswith(b"BM") and data[6:10] == b"\x00" * 4:
        return "image/bmp"
    if data.startswith((b"8BPS\x00\x01", b"8BPS\x00\x02")):
        return "image/vnd.adobe.photoshop"
    if data.startswith((b"%!PS", b"\xc5\xd0\xd3\xc6")):
        return "application/postscript"
    start = data[:1024].lstrip(b"\xef\xbb\xbf \t\r\n").lower()
    if start.startswith((b"<!doctype html", b"<html")):
        return "text/html"
    return _sniff_text(data[:65536], filename)


_LUT_SIZE = re.compile(rb"^[ \t]*LUT_[13]D_SIZE[ \t]+\d+[ \t\r]*$", re.MULTILINE)


def sniff_media(data: bytes) -> str | None:
    """Footage, sound and 3D files of a composition.

    Stored as sent and only ever served as an attachment.
    """
    head = data[:12]
    if head[4:8] == b"ftyp":
        brand = head[8:12]
        if brand in (b"avif", b"avis", b"heic", b"heix", b"mif1"):
            return None
        if brand == b"qt  ":
            return "video/quicktime"
        return "audio/mp4" if brand in (b"M4A ", b"M4B ") else "video/mp4"
    if head[4:8] in (b"moov", b"mdat", b"wide"):
        return "video/quicktime"
    if head.startswith(b"\x1aE\xdf\xa3"):
        return "video/webm" if b"webm" in data[:64] else "video/x-matroska"
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        return "audio/wav"
    if head[:4] == b"glTF" and head[4:8] == b"\x02\x00\x00\x00":
        return "model/gltf-binary"
    if head[:8] == b"RMSH\x01\x00\x00\x00":
        return "application/x-rune-mesh"
    if head.startswith((b"#?RADIANCE", b"#?RGBE")):
        return "image/vnd.radiance"
    if head.startswith(b"v/1\x01"):
        return "image/x-exr"
    if head.startswith(b"OggS"):
        return "audio/ogg"
    if head.startswith(b"fLaC"):
        return "audio/flac"
    if head.startswith(b"ID3"):
        return "audio/mpeg"
    # A .cube colour look is plain text that says how many steps it has.
    if _LUT_SIZE.search(data[:4096]) and b"\x00" not in data[:4096]:
        return "application/x-cube"
    if len(head) >= 2 and head[0] == 0xFF:
        if head[1] & 0xF6 == 0xF0:
            return "audio/aac"
        if head[1] & 0xE0 == 0xE0 and head[1] & 0x06:
            return "audio/mpeg"
    return None


def process(
    data: bytes,
    *,
    filename: str = "",
    deliverable: bool = False,
    playable: bool = False,
    library: bool = False,
) -> ProcessedFile:
    """Blocking and CPU-bound: call through asyncio.to_thread. `library` also takes Rune's own."""
    if not data:
        raise _reject("empty_file", "The file is empty")
    mime = sniff(data)
    if deliverable:
        # HTML may contain an inline <svg>, so it is recognised first.
        mime = sniff_deliverable(data, filename) or mime
    elif library and data.startswith(ZIP):
        found = _sniff_archive(data)
        mime = found if found in RUNE_ARCHIVES else None
    if mime is None and (playable or library):
        mime = sniff_media(data)
    if mime is None:
        raise _reject("unsupported_type", "This file type is not allowed", 415)
    if mime in _RASTER_FORMATS:
        # A final file reaches the client bit for bit: it is only ever handed out as a download.
        return _raster(data, mime, as_sent=deliverable)
    if mime == "image/svg+xml":
        check_svg(data)
    return ProcessedFile(data, mime, _sha(data))


# Judged by their beginning and stored as sent, so they may be larger than what fits in memory.
_STREAMED = ("video/", "audio/", "model/", "image/tiff", "image/x-exr", "image/vnd.")
_STREAMED += ("application/", "text/csv")


def _size_of(path: Path, mime: str) -> tuple[int, int]:
    """From the header: the pixels of a file this large are not decoded here."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", Image.DecompressionBombWarning)
            with Image.open(path, formats=[_RASTER_FORMATS[mime]]) as image:
                return image.size
    except Exception as exc:
        raise _reject("invalid_image", "Image could not be decoded") from exc


def process_large(
    path: Path, size: int, sha256: str, *, filename: str = "", deliverable: bool = False
) -> ProcessedFile:
    """A file on disk that is not read as a whole. Pictures, vectors and fonts, which have to be
    looked at from end to end, are refused at this size."""
    with path.open("rb") as handle:
        head = handle.read(65536)
    mime = None
    if deliverable or head.startswith(ZIP):
        mime = sniff_deliverable(head, filename, path)
    if not deliverable and mime not in RUNE_ARCHIVES:
        mime = None
    mime = mime or sniff_media(head) or sniff(head)
    if mime is None:
        raise _reject("unsupported_type", "This file type is not allowed", 415)
    if deliverable and mime in _RASTER_FORMATS:
        width, height = _size_of(path, mime)
        return ProcessedFile(b"", mime, sha256, width, height, path=path, size=size)
    if not mime.startswith(_STREAMED) and not (deliverable and mime.startswith("font/")):
        raise _reject("payload_too_large", "A picture or font of this size is not accepted", 413)
    return ProcessedFile(b"", mime, sha256, path=path, size=size)

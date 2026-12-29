"""What a client may see of a design under review: pages drawn by the Studio, checked here.

The archive holds `view.json` and the pictures and fonts its pages show. A page is markup and a
stylesheet, never the project: what is not drawn is not in it. Files are named by the pages as
`rune:f1.webp`, and nothing else can be loaded.
"""

import json
import re
import zipfile
import zlib
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.core.errors import AppError

MAX_FILES = 2000
MAX_UNPACKED = 150 * 1024 * 1024
MAX_TEXT = 40 * 1024 * 1024

FILE = re.compile(r"f\d{1,5}\.(?:png|jpg|webp|avif|gif|woff2|woff|ttf|otf)\Z")
_NAMED = re.compile(r"rune:(f\d{1,5}\.[a-z0-9]{2,5})(?![a-z0-9.])")
_CSS_URL = re.compile(r"url\(\s*(['\"]?)\s*([^'\")\s]*)", re.IGNORECASE)
_DATA_IMAGE = re.compile(r"data:image/(?:png|jpeg|gif|webp|avif|svg\+xml)[;,]", re.IGNORECASE)
_NODE = re.compile(r"[A-Za-z0-9_-]{1,64}\Z")
_FAMILY = r"^[A-Za-z0-9][A-Za-z0-9 -]{0,99}$"

_REFUSED_TAGS = frozenset(
    """
    script iframe frame frameset object embed applet link meta base style form template portal
    audio video source track noscript slot plaintext xmp noembed noframes textarea title
    foreignobject animate animatetransform animatemotion set
    """.split()  # noqa: SIM905
)
_REFUSED_ATTRIBUTES = frozenset(
    """
    action formaction srcdoc srcset http-equiv ping manifest background data nonce autofocus
    codebase cite usemap xml:base poster
    """.split()  # noqa: SIM905
)


class Font(BaseModel):
    model_config = ConfigDict(extra="forbid")

    family: str = Field(pattern=_FAMILY)
    weights: list[int] = Field(min_length=1, max_length=20)


class Page(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    name: str = Field(min_length=1, max_length=120)
    width: int = Field(ge=1, le=20000)
    height: int = Field(ge=1, le=20000)
    fixed: bool  # a frame of that size; otherwise it is as long as its content
    dir: str = Field(default="", pattern=r"^(ltr|rtl)?$")
    root: str = Field(default="", max_length=200, pattern=r"^[A-Za-z0-9_ -]*$")
    fonts: list[Font] = Field(default_factory=list, max_length=60)
    css: str
    html: str


class _View(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pages: list[Page] = Field(max_length=200)


@dataclass(frozen=True)
class View:
    pages: list[dict[str, Any]]
    files: dict[str, bytes]
    nodes: list[str]


def _refused(why: str) -> AppError:
    return AppError(422, "bad_client_view", f"The client's view cannot be used: {why}")


def _check_css(text: str) -> None:
    lowered = text.lower()
    # An escape could spell a word that is looked for here.
    if any(
        word in lowered for word in ("@import", "image-set", "src(", "</", "@charset")
    ) or re.search(r"\\[0-9a-f]*[uUrRlL(@iI]", text):
        raise _refused("a stylesheet loads something")
    for _, url in _CSS_URL.findall(text):
        if url.startswith("#") or _DATA_IMAGE.match(url):
            continue
        if not (url.startswith("rune:") and FILE.match(url[5:])):
            raise _refused("a stylesheet loads something")


class _Checker(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.nodes: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in _REFUSED_TAGS:
            raise _refused(f"<{tag[:30]}> is not allowed")
        for name, raw in attrs:
            value = raw or ""
            if name.startswith("on") or name in _REFUSED_ATTRIBUTES:
                raise _refused(f"the attribute {name[:30]} is not allowed")
            if name in ("href", "xlink:href", "src"):
                shown = value.startswith("rune:") and FILE.match(value[5:])
                if not (shown or value.startswith("#") or _DATA_IMAGE.match(value)):
                    raise _refused("an address in a page is not allowed")
            if name == "style" or "url(" in value.lower():
                _check_css(value)
            if name in ("data-rune-id", "data-rune-part") and _NODE.match(value):
                self.nodes.add(value)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)

    def handle_comment(self, data: str) -> None:
        raise _refused("a page holds a comment")

    # Browsers end these elsewhere than this parser does, so what follows could be anything.
    handle_decl = unknown_decl = handle_pi = handle_comment


def read(archive: Path) -> View:
    """Unpacked within limits. Every file is shown by a page, and every file shown is there."""
    broken = _refused("it is not a readable ZIP file")
    files: dict[str, bytes] = {}
    text = None
    try:
        with zipfile.ZipFile(archive) as zf:
            entries = zf.infolist()
            if len(entries) > MAX_FILES or sum(e.file_size for e in entries) > MAX_UNPACKED:
                raise AppError(413, "client_view_too_large", "The design is too large for a review")
            for entry in entries:
                if entry.filename == "view.json" and entry.file_size <= MAX_TEXT:
                    text = zf.read(entry)
                elif FILE.match(entry.filename) and entry.filename not in files:
                    files[entry.filename] = zf.read(entry)
                else:
                    raise _refused("a file does not belong to it")
        view = _View.model_validate(json.loads(text or b""))
    except (zipfile.BadZipFile, zlib.error, NotImplementedError, RuntimeError, EOFError) as exc:
        raise broken from exc
    except (ValidationError, ValueError, RecursionError) as exc:
        raise _refused("its pages cannot be read") from exc
    if len({p.id for p in view.pages}) != len(view.pages):
        raise _refused("a page is in it twice")
    nodes: set[str] = set()
    named: set[str] = set()
    for page in view.pages:
        _check_css(page.css)
        checker = _Checker()
        try:
            checker.feed(page.html)
            checker.close()
        except (AssertionError, RecursionError) as exc:
            raise _refused("its pages cannot be read") from exc
        nodes |= checker.nodes
        named |= set(_NAMED.findall(page.css)) | set(_NAMED.findall(page.html))
    if named != set(files):
        raise _refused("its files are not those its pages show")
    return View([p.model_dump() for p in view.pages], files, sorted(nodes))

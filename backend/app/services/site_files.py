"""Turning an uploaded website into files that are safe to serve. The client is not trusted.

The HTML is read and written anew from an allow list, so only what is listed here can reach a
visitor. No uploaded script is ever kept: the two scripts a page may name are rebuilt from the
server's own copies, taking nothing but checked data from the upload (ADR-0029).
"""

import json
import re
import zipfile
import zlib
from dataclasses import dataclass
from html import escape
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
from typing import Any

from app.core.errors import AppError
from app.services import media, picture_notes, site_forms

_RUNTIME = json.loads(
    (Path(__file__).resolve().parents[1] / "contracts" / "publish-runtime.json").read_text("utf-8")
)
MOTION: str = _RUNTIME["motion"]
INTERACTIONS_START: str = _RUNTIME["interactions"][0]
INTERACTIONS_END: str = _RUNTIME["interactions"][1]

# \Z, because `$` would allow a line break after the name.
PAGE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*\.html\Z")
_ASSET = re.compile(r"^(?:assets|fonts)/[a-z0-9]+(?:-[a-z0-9]+)*\.([a-z0-9]{2,5})\Z")
# One for every language whose pages are set otherwise.
_STYLES = re.compile(r"^styles(?:-[a-z0-9]+)*\.css\Z")
_LANGUAGE = re.compile(r"^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*\Z")
# Left out without complaint: the server writes its own, or has no use for them.
_IGNORED = {"sitemap.xml", "robots.txt"}
MAX_PATH = 100
# By key: the definition, and the first page that shows it.
Forms = dict[str, tuple[site_forms.Form, str]]

TYPES = {
    "html": "text/html; charset=utf-8",
    "css": "text/css; charset=utf-8",
    "js": "text/javascript; charset=utf-8",
    "png": "image/png",
    "jpg": "image/jpeg",
    "webp": "image/webp",
    "avif": "image/avif",
    "gif": "image/gif",
    "woff2": "font/woff2",
    "woff": "font/woff",
    "ttf": "font/ttf",
    "otf": "font/otf",
    "mp4": "video/mp4",
    "webm": "video/webm",
}
_MAGIC = {
    "png": lambda d: d.startswith(b"\x89PNG\r\n\x1a\n"),
    "jpg": lambda d: d.startswith(b"\xff\xd8\xff"),
    "webp": lambda d: d[:4] == b"RIFF" and d[8:12] == b"WEBP",
    "avif": lambda d: d[4:8] == b"ftyp" and b"avi" in d[8:32],
    "gif": lambda d: d[:6] in (b"GIF87a", b"GIF89a"),
    "woff2": lambda d: d[:4] == b"wOF2",
    "woff": lambda d: d[:4] == b"wOFF",
    "ttf": lambda d: d[:4] in (b"\x00\x01\x00\x00", b"true"),
    "otf": lambda d: d[:4] == b"OTTO",
    "mp4": lambda d: media.sniff_media(d) == "video/mp4",
    "webm": lambda d: media.sniff_media(d) == "video/webm",
}

_TAGS = frozenset(
    """
    html head meta title link script body div span p a ul ol li section header footer nav main aside
    article figure figcaption h1 h2 h3 h4 h5 h6 blockquote small br wbr hr strong em b i u s sub sup
    mark code pre time abbr img picture video source dialog button label table thead tbody tfoot tr
    td th caption colgroup col svg g path rect circle ellipse line polyline polygon defs clippath
    mask pattern lineargradient radialgradient stop filter fegaussianblur feoffset feflood
    fecomposite femerge femergenode fecolormatrix fecomponenttransfer fefunca fefuncb fefuncg
    fefuncr feblend femorphology feturbulence fedisplacementmap fedropshadow fediffuselighting
    fespecularlighting fepointlight fedistantlight fespotlight feimage fetile feconvolvematrix image
    use symbol desc text tspan textpath marker
    """.split()  # noqa: SIM905
)
_VOID = frozenset(
    """
    meta link br wbr hr img col source
    """.split()  # noqa: SIM905
)
_ATTRIBUTE = re.compile(r"^[a-z][a-z0-9_.:-]*\Z")
_REFUSED_ATTRIBUTES = frozenset(
    """
    action formaction srcdoc srcset http-equiv ping manifest background data is nonce autofocus
    codebase cite usemap xml:base
    """.split()  # noqa: SIM905
)
# Attributes whose value a browser reads as CSS, so it may name a file to load.
_CSS_ATTRIBUTES = frozenset(
    """
    style fill stroke filter mask clip-path marker-start marker-mid marker-end
    """.split()  # noqa: SIM905
)
_URL_ATTRIBUTES = frozenset({"href", "src", "xlink:href", "poster"})
_SCHEME = re.compile(r"^([a-z][a-z0-9+.-]*):")
_DATA_IMAGE = re.compile(r"^data:image/(?:png|jpeg|gif|webp|avif|svg\+xml)[;,]")
_CSS_URL = re.compile(r"url\(\s*(['\"]?)\s*([^'\")\s]*)", re.IGNORECASE)


def _refused(path: str, why: str) -> AppError:
    return AppError(422, "unsafe_site", f"{path}: {why}", {"file": path})


def _bare(url: str) -> str:
    """A URL as a browser reads it: without the spaces and control characters it drops."""
    return "".join(c for c in url if c > " ").lower().replace("\\", "/")


def _climbs(bare: str) -> bool:
    """Whether it leads out of the site's folder, to other sites. %2e is a dot to browsers."""
    path = bare.split("?")[0].split("#")[0].replace("%2e", ".")
    return ".." in path.split("/")


def _link_allowed(url: str) -> bool:
    """Where a visitor may be taken: the site itself, a web page, mail or a phone."""
    bare = _bare(url)
    scheme = _SCHEME.match(bare)
    return not scheme or scheme[1] in ("http", "https", "mailto", "tel")


def _resource_allowed(url: str) -> bool:
    """What a page may load: its own files and pictures written into it."""
    bare = _bare(url)
    if bare.startswith("data:"):
        return bool(_DATA_IMAGE.match(bare))
    return not (bare.startswith("/") or _SCHEME.match(bare) or _climbs(bare))


def check_css(path: str, text: str) -> None:
    if "@import" in text.lower():
        raise _refused(path, "a stylesheet must not import another")
    for _, url in _CSS_URL.findall(text):
        bare = _bare(url)
        if bare.startswith("data:") or bare.startswith("#"):
            continue
        if bare.startswith("/") or _SCHEME.match(bare) or _climbs(bare):
            raise _refused(path, "a stylesheet must only load the site's own files")


def _check_actions(path: str, raw: str, delayed: bool = False) -> None:
    try:
        rules = json.loads(raw)["rules"] if delayed else json.loads(raw)
        for rule in rules:
            for action in rule["actions"]:
                if action["do"] == "go" and not _link_allowed(str(action["href"])):
                    raise _refused(path, "an interaction leads somewhere that is not allowed")
    except (ValueError, TypeError, KeyError, RecursionError) as exc:
        raise _refused(path, "an interaction cannot be read") from exc


class _Rewriter(HTMLParser):
    def __init__(self, path: str) -> None:
        super().__init__(convert_charrefs=True)
        self.path = path
        self.out: list[str] = ["<!doctype html>\n"]
        self.in_script = False
        # Forms the server wrote, by key; `skipped` counts the divs of what one replaced.
        self.forms: Forms = {}
        self.skipped = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._open(tag, attrs, False)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._open(tag, attrs, True)

    def _form(self, kept: dict[str, str], closed: bool) -> None:
        """Writes the form in place of the element and everything the upload put inside it."""
        form = site_forms.read_definition(self.path, kept.pop("data-form"))
        if self.forms.setdefault(form.id, (form, self.path))[0] != form:
            raise _refused(self.path, "two different forms have the same key")
        text = "".join(f' {k}="{escape(v)}"' for k, v in kept.items())
        self.out.append(site_forms.write_form(form, text, site_forms.stamp_slot(form.id)))
        self.skipped = 0 if closed else 1

    def _open(self, tag: str, attrs: list[tuple[str, str | None]], closed: bool) -> None:
        if self.skipped:
            self.skipped += tag == "div" and not closed
            return
        if tag not in _TAGS:
            raise _refused(self.path, f"<{tag[:30]}> is not allowed")
        kept: dict[str, str] = {}
        for name, value in attrs:
            value = value or ""
            if not _ATTRIBUTE.match(name) or name.startswith("on") or name in _REFUSED_ATTRIBUTES:
                raise _refused(self.path, f"the attribute {name[:30]} is not allowed")
            if name in _URL_ATTRIBUTES and tag != "link":
                allowed = (
                    _link_allowed(value)
                    if tag == "a" and name != "src"
                    else _resource_allowed(value)
                )
                if not allowed:
                    raise _refused(self.path, f"the address in {name} is not allowed")
            if name in _CSS_ATTRIBUTES:
                check_css(self.path, value)
            if name in ("data-ix", "data-hover", "data-delay"):
                _check_actions(self.path, value, delayed=name == "data-delay")
            kept.setdefault(name, value)  # a browser keeps the first of two
        if "data-form" in kept:
            if tag != "div":
                raise _refused(self.path, "a form cannot be read")
            self._form(kept, closed)
            return
        if tag == "link":
            rel, href = kept.get("rel"), kept.get("href", "")
            if rel == "stylesheet" and _STYLES.match(href):
                kept = {"rel": rel, "href": href}
            elif (
                rel == "alternate"
                and PAGE.match(href)
                and _LANGUAGE.match(kept.get("hreflang", ""))
            ):
                kept = {"rel": rel, "hreflang": kept["hreflang"], "href": href}
            else:
                return  # canonical links and requests to other hosts are left out
        elif tag == "meta":
            named = kept.get("name") in ("viewport", "description")
            if not (named or "charset" in kept or kept.get("property", "").startswith("og:")):
                return
        elif tag == "script":
            if kept.get("src") not in ("motion.js", "interactions.js"):
                raise _refused(self.path, "scripts in pages are not allowed")
            kept = {"src": kept["src"]} | ({"defer": ""} if "defer" in kept else {})
            self.in_script = True
        text = "".join(f' {k}="{escape(v)}"' for k, v in kept.items())
        self.out.append(f"<{tag}{text}>")
        if closed and tag not in _VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag: str) -> None:
        if self.skipped:
            self.skipped -= tag == "div"
            return
        if tag in _TAGS and tag not in _VOID:
            if tag == "script":
                self.in_script = False
            self.out.append(f"</{tag}>")

    def handle_data(self, data: str) -> None:
        if self.skipped:
            return
        if self.in_script:
            if data.strip():
                raise _refused(self.path, "scripts in pages are not allowed")
            return
        self.out.append(escape(data, quote=False))


def clean_html(path: str, text: str, forms: Forms | None = None) -> str:
    """`forms` collects the forms of the page, and must agree with those of other pages."""
    rewriter = _Rewriter(path)
    if forms is not None:
        rewriter.forms = forms
    try:
        rewriter.feed(text)
        rewriter.close()
    except (AssertionError, RecursionError) as exc:  # html.parser on broken markup
        raise _refused(path, "the page cannot be read") from exc
    if rewriter.in_script:
        raise _refused(path, "a script is not closed")
    if rewriter.skipped:
        raise _refused(path, "a form is not closed")
    return "".join(rewriter.out)


def _flat(value: Any) -> bool:
    return isinstance(value, str | int | float | bool)


def clean_interactions(path: str, text: str) -> str:
    """The server's runtime with the upload's data, checked and written anew."""
    refused = _refused(path, "this is not the interaction script of a Rune website")
    marker = "\nstartInteractions(document,"  # the data is one line, so it cannot hold this
    at = text.find(marker)
    if at < 0 or not text.endswith(INTERACTIONS_END):
        raise refused
    try:
        data = json.loads(text[at + len(marker) : -len(INTERACTIONS_END)])
        key, variables, modes = data["key"], data["vars"], data["modes"]
        if not (
            isinstance(key, str)
            and all(k != "__proto__" and _flat(v) for k, v in variables.items())
            and all(
                k != "__proto__" and all(isinstance(m, str) for m in v) for k, v in modes.items()
            )
        ):
            raise refused
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError) as exc:
        raise refused from exc
    safe = json.dumps({"key": key, "vars": variables, "modes": modes}, separators=(",", ":"))
    return f"{INTERACTIONS_START}{safe}{INTERACTIONS_END}"


# Written by `_Rewriter`, so the attributes stand in this order.
_ELSEWHERE = re.compile(
    rb'(<meta property="og:image" content="|<link rel="alternate" hreflang="[A-Za-z0-9-]+" href=")'
    rb'(?=[a-z0-9/.-]+">)'
)


def with_address(page: bytes, address: str) -> bytes:
    """What is read apart from the page needs its whole address: the picture beside a shared link,
    and the same page in other languages."""
    return _ELSEWHERE.sub(lambda found: found[1] + address.encode(), page)


@dataclass(frozen=True)
class SiteFile:
    path: str
    mime: str
    data: bytes


def _without_notes(path: str, mime: str, data: bytes) -> bytes:
    """Where a photo was taken is nobody's business, also when an older Studio sends it. A file
    whose notes cannot be found for certain is drawn anew."""
    clean = picture_notes.strip(data)
    if clean is not None:
        return clean
    try:
        return media.process(data).data
    except AppError as exc:
        raise _refused(path, "the picture is damaged") from exc


def _clean(path: str, data: bytes, forms: Forms) -> SiteFile | None:
    extension = path.rsplit(".", 1)[-1]
    if PAGE.match(path) or _STYLES.match(path) or path in ("motion.js", "interactions.js"):
        if path == "motion.js":
            return SiteFile(path, TYPES["js"], MOTION.encode())
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise _refused(path, "not UTF-8 text") from exc
        if extension == "css":
            check_css(path, text)
        elif path == "interactions.js":
            text = clean_interactions(path, text)
        else:
            text = clean_html(path, text, forms)
        return SiteFile(path, TYPES[extension], text.encode("utf-8", "replace"))
    found = _ASSET.match(path)
    if found and found[1] == "bin":
        return None  # a kind of file the exporter has no type for, so pages could not show it
    if not found or found[1] not in _MAGIC:
        raise _refused(path[:MAX_PATH], "this file is not part of a website")
    if not _MAGIC[found[1]](data):
        raise _refused(path, "the file is not what its name says")
    mime = TYPES[found[1]]
    if mime.startswith("image/"):
        data = _without_notes(path, mime, data)
    elif mime == "video/mp4":
        film = picture_notes.strip_film(data)
        if film is None:
            raise _refused(path, "the film is damaged")
        data = film
    return SiteFile(path, mime, data)


@dataclass(frozen=True)
class Site:
    files: list[SiteFile]
    forms: Forms


def read_site(archive: bytes, home: str, *, max_bytes: int, max_files: int) -> Site:
    """The ZIP of a website export, unpacked within limits and made safe."""
    broken = AppError(422, "invalid_archive", "The upload is not a readable ZIP file")
    too_big = AppError(413, "site_too_large", "The website is too large to publish")
    out: list[SiteFile] = []
    forms: Forms = {}
    seen: set[str] = set()
    try:
        with zipfile.ZipFile(BytesIO(archive)) as zf:
            entries = [e for e in zf.infolist() if not e.is_dir()]
            if len(entries) > max_files or sum(e.file_size for e in entries) > max_bytes:
                raise too_big
            for entry in entries:
                path = entry.filename
                if path in _IGNORED:
                    continue
                if len(path) > MAX_PATH or path in seen:
                    raise _refused(path[:MAX_PATH], "this file name is not allowed")
                seen.add(path)
                with zf.open(entry) as handle:
                    data = handle.read(entry.file_size + 1)
                if len(data) > entry.file_size:
                    raise broken
                cleaned = _clean(path, data, forms)
                if cleaned:
                    out.append(cleaned)
    except (zipfile.BadZipFile, zlib.error, NotImplementedError, RuntimeError, EOFError) as exc:
        raise broken from exc
    if not PAGE.match(home) or home not in {f.path for f in out}:
        raise AppError(422, "no_home_page", "The website has no first page")
    if len(forms) > site_forms.MAX_FORMS:
        raise AppError(422, "too_many_forms", "A website can have 20 forms")
    return Site(out, forms)

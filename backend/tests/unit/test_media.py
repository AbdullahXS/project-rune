"""The upload pipeline on its own: hostile SVG, sniffing, bombs."""

import io

import pytest
from PIL import Image

from app.core.errors import AppError
from app.services import media

NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"'


def svg(body: str, attrs: str = "") -> bytes:
    return f"<svg {NS} {attrs}>{body}</svg>".encode()


@pytest.mark.parametrize(
    "data",
    [
        svg("<script/>"),
        svg('<foreignObject><p xmlns="http://www.w3.org/1999/xhtml">x</p></foreignObject>'),
        svg('<h:script xmlns:h="http://www.w3.org/1999/xhtml">1</h:script>'),
        svg('<rect onclick="x()"/>'),
        svg("", 'OnLoad="x()"'),
        svg('<a href="javascript:alert(1)"/>'),
        svg('<a xlink:href=" JavaScript:alert(1)"/>'),
        svg('<image href="https://evil.example/x.png"/>'),
        svg('<image href="data:image/svg+xml;base64,AAAA"/>'),
        svg('<use href="other.svg#a"/>'),
        svg('<rect fill="url(http://evil.example/x)"/>'),
        svg("<rect style=\"background:url( '//evil.example/x')\"/>"),
        svg("<style>@import 'http://evil.example/x.css';</style>"),
        svg("<style>a{fill:u\\72l(http://e)}</style>"),
        svg("<style><![CDATA[a{fill:url(http://e)}]]></style>"),
        svg('<set attributeName="href" to="javascript:alert(1)"/>'),
        svg('<animate attributeName="xlink:href" values="javascript:x"/>'),
        svg('<g xml:base="http://evil.example/"/>'),
        b'<?xml-stylesheet href="http://e/x.css"?>' + svg(""),
        b'<!DOCTYPE svg SYSTEM "http://evil.example/x.dtd">' + svg(""),
        b'<?xml version="1.0"?><!DOCTYPE s [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + svg("&x;"),
        "<svg xmlns='http://www.w3.org/2000/svg'/>".encode("utf-16"),
        b"<svg><rect/></svg>",
        b"<svg xmlns='http://www.w3.org/2000/svg'><unclosed></svg>",
    ],
)
def test_unsafe_svg_is_rejected(data):
    with pytest.raises(AppError) as err:
        media.process(data)
    assert err.value.status_code in (415, 422)


def test_safe_svg_is_kept_byte_for_byte():
    data = svg(
        '<defs><linearGradient id="g"/></defs><rect fill="url(#g)" style="stroke:url(\'#g\')"/>'
        '<use xlink:href="#g"/><image href="data:image/png;base64,iVBORw0KGgo="/>'
        '<animate attributeName="opacity" values="0;1"/>'
    )
    result = media.process(b'<?xml version="1.0" encoding="UTF-8"?>\n' + data)
    assert result.mime == "image/svg+xml" and result.kind == "vector" and data in result.data


@pytest.mark.parametrize(
    ("head", "mime"),
    [
        (b"wOF2....", "font/woff2"),
        (b"wOFF....", "font/woff"),
        (b"\x00\x01\x00\x00....", "font/ttf"),
        (b"OTTO....", "font/otf"),
        (b"%PDF-1.7", "application/pdf"),
        (b"PK\x03\x04", None),
        (b"<!DOCTYPE html>", None),
    ],
)
def test_sniffing(head, mime):
    assert media.sniff(head) == mime


@pytest.mark.parametrize("fmt", ["PNG", "JPEG", "WEBP", "AVIF", "GIF"])
def test_rasters_round_trip_with_thumbnail(fmt):
    out = io.BytesIO()
    Image.new("RGB", (640, 400), (10, 20, 30)).save(out, fmt)
    result = media.process(out.getvalue())
    assert result.mime == f"image/{fmt.lower()}" and (result.width, result.height) == (640, 400)
    with Image.open(io.BytesIO(result.thumbnail)) as thumb:
        assert thumb.format == "WEBP" and max(thumb.size) == 320


def test_animation_survives_and_bombs_do_not(monkeypatch):
    frames = [Image.new("RGB", (4, 4), (i * 80, 0, 0)) for i in range(3)]
    out = io.BytesIO()
    frames[0].save(out, "GIF", save_all=True, append_images=frames[1:], duration=50, comment=b"hi")
    result = media.process(out.getvalue())
    with Image.open(io.BytesIO(result.data)) as image:
        assert image.n_frames == 3 and "comment" not in image.info

    monkeypatch.setattr(media, "MAX_PIXELS", 100)
    big = io.BytesIO()
    Image.new("1", (50, 50)).save(big, "PNG")
    with pytest.raises(AppError) as err:
        media.process(big.getvalue())
    assert err.value.code == "image_too_large"

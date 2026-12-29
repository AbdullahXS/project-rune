"""Pages drawn by a Studio are foreign input: nothing in them may run or load anything else."""

import json
import zipfile

import pytest

from app.core.errors import AppError
from app.services import view_files

PAGE = {"id": "p_1", "name": "Home", "width": 1280, "height": 800, "fixed": False}


def packed(tmp_path, html="", css="", files=(), page=None, raw=None):
    path = tmp_path / "view.zip"
    with zipfile.ZipFile(path, "w") as archive:
        body = {"pages": [{**PAGE, "css": css, "html": html, **(page or {})}]}
        archive.writestr("view.json", raw if raw is not None else json.dumps(body))
        for name in files:
            archive.writestr(name, b"x")
    return path


def test_a_page_with_its_files_and_elements(tmp_path):
    html = (
        '<div data-rune-id="n_1" style="background-image:url(rune:f1.webp)">'
        '<img src="rune:f2.jpg" alt="A house"><b data-rune-part="n_2">Hi</b>'
        '<svg><use href="#a"/><path d="M0 0"/></svg><a href="#">More</a></div>'
    )
    css = '@font-face{src:url("rune:f3.woff2")}'
    css += '.a{mask:url(#m);background:url("data:image/png;base64,AA")}'
    view = view_files.read(packed(tmp_path, html, css, ["f1.webp", "f2.jpg", "f3.woff2"]))
    assert view.nodes == ["n_1", "n_2"] and set(view.files) == {"f1.webp", "f2.jpg", "f3.woff2"}
    assert view.pages[0]["html"] == html


@pytest.mark.parametrize(
    "html",
    [
        "<script>alert(1)</script>",
        "<SCRIPT src=x></SCRIPT>",
        "<svg><script>1</script></svg>",
        "<iframe></iframe>",
        "<svg><foreignObject><p>x</p></foreignObject></svg>",
        "<svg><animate attributeName=href></animate></svg>",
        '<img src="rune:f1.webp" onerror="x">',
        "<img/src=x/onerror=alert(1)>",
        '<img src="https://example.com/a.png">',
        '<img src="//example.com/a.png">',
        '<img srcset="https://example.com/a.png 2x">',
        '<a href="javascript:alert(1)">x</a>',
        '<a href="&#106;avascript:alert(1)">x</a>',
        '<a href="https://example.com">x</a>',
        '<form action="https://example.com"></form>',
        '<meta http-equiv="refresh" content="0;url=https://example.com">',
        '<base href="https://example.com">',
        '<link rel="stylesheet" href="https://example.com/a.css">',
        "<style>@import 'https://example.com'</style>",
        '<p style="background:url(https://example.com/a)">x</p>',
        '<p style="background:u\\72l(https://example.com/a)">x</p>',
        "<p style=\"background:image-set('https://example.com/a' 1x)\">x</p>",
        '<img src="data:text/html,x">',
        "<!-- a note of the team -->",
        "<plaintext>",
        "<![CDATA[><img src=x onerror=alert(1)>]]>",
        "<?x ><img src=x onerror=alert(1)>?>",
        "<!doctype html>",
    ],
)
def test_nothing_that_runs_or_loads_is_taken(tmp_path, html):
    with pytest.raises(AppError) as error:
        view_files.read(packed(tmp_path, html))
    assert error.value.code == "bad_client_view"


@pytest.mark.parametrize(
    "css",
    [
        "@import url(rune:f1.webp);",
        ".a{background:url(https://example.com/a)}",
        ".a{background:url( 'http://example.com/a' )}",
        "</style><script>alert(1)</script>",
        ".a{background:\\75rl(https://example.com)}",
        ".a{background:image-set('https://example.com/a' 1x)}",
        "@font-face{src:url(rune:../f1.woff2)}",
    ],
)
def test_a_stylesheet_loads_only_its_own_files(tmp_path, css):
    with pytest.raises(AppError):
        view_files.read(packed(tmp_path, css=css))


def test_no_file_too_many_and_none_missing(tmp_path):
    shown = '<img src="rune:f1.webp">'
    for files in ([], ["f1.webp", "f2.webp"], ["f1.webp", "secret.psd"], ["f1.webp", "../f2.png"]):
        with pytest.raises(AppError):
            view_files.read(packed(tmp_path, shown, files=files))
    for page in ({"id": "../x"}, {"notes": "internal"}, {"root": '"><script>'}):
        with pytest.raises(AppError):
            view_files.read(packed(tmp_path, page=page))
    for raw in ("", "[]", "{", "[" * 100_000):
        with pytest.raises(AppError):
            view_files.read(packed(tmp_path, raw=raw))


def test_no_archive_and_one_that_grows(tmp_path, monkeypatch):
    path = tmp_path / "view.zip"
    path.write_bytes(b"PK\x03\x04 nothing")
    with pytest.raises(AppError):
        view_files.read(path)
    monkeypatch.setattr(view_files, "MAX_UNPACKED", 10)
    with pytest.raises(AppError) as error:
        view_files.read(packed(tmp_path, "<p>a long page</p>"))
    assert error.value.status_code == 413

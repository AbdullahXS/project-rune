"""Pictures of published sites lose the place of a photo without being encoded anew."""

import io

import pytest
from PIL import Image, ImageCms, PngImagePlugin, features

from app.services.picture_notes import strip

XMP = b"<x:xmpmeta>Pat's secret place</x:xmpmeta>"
WHO = "Pat's camera"
RIGHT = "(c) Pat Lund"


def exif(turn: int = 6) -> bytes:
    notes = Image.Exif()
    notes[0x0112] = turn
    notes[0x010F] = WHO
    notes[0x8298] = RIGHT
    gps = notes.get_ifd(0x8825)
    gps[1], gps[2] = "N", (52.0, 31.0, 12.34)
    gps[3], gps[4] = "E", (13.0, 24.0, 17.56)
    return notes.tobytes()


def picture(kind: str) -> bytes:
    image = Image.effect_noise((64, 40), 60).convert("RGB")
    out = io.BytesIO()
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    more: dict = {"exif": exif(), "icc_profile": profile}
    if kind == "PNG":
        words = PngImagePlugin.PngInfo()
        words.add_itxt("XML:com.adobe.xmp", XMP.decode())
        words.add_text("Comment", "Pat's comment")
        more["pnginfo"] = words
    elif kind == "GIF":
        more = {"comment": b"Pat's comment", "loop": 0}
        more |= {"save_all": True, "append_images": [image.rotate(90)]}
    else:
        more["xmp"] = XMP
    if kind == "JPEG":
        more["comment"] = b"Pat's comment"
    image.save(out, kind, **more)
    return out.getvalue()


@pytest.mark.parametrize("kind", ["JPEG", "PNG", "WEBP", "GIF", "AVIF"])
def test_notes_go_and_the_picture_stays(kind):
    if kind == "AVIF" and not features.check("avif"):
        pytest.skip("this Pillow writes no AVIF")
    data = picture(kind)
    assert b"Pat's" in data
    clean = strip(data)
    assert clean is not None and len(clean) <= len(data)
    assert b"Pat's" not in clean
    before, after = Image.open(io.BytesIO(data)), Image.open(io.BytesIO(clean))
    assert before.convert("RGB").tobytes() == after.convert("RGB").tobytes()
    assert before.info.get("icc_profile") == after.info.get("icc_profile")
    assert not after.getexif().get_ifd(0x8825)
    if kind == "GIF":
        assert after.n_frames == 2 and after.info["loop"] == 0
    elif kind != "AVIF":  # an AVIF says in its own way how it is turned
        assert after.getexif().get(0x0112) == 6
        assert after.getexif().get(0x8298) == RIGHT
    assert strip(clean) == clean  # nothing more to take out


def test_a_picture_without_notes_is_the_same():
    out = io.BytesIO()
    Image.new("RGB", (8, 8), "red").save(out, "PNG")
    assert strip(out.getvalue()) == out.getvalue()


def test_a_damaged_file_is_never_passed_as_clean():
    for kind in ("PNG", "WEBP", "GIF"):
        data = picture(kind)
        assert strip(data[: len(data) // 2]) is None, kind
    for data in (b"", b"\xff\xd8", b"\xff\xd8\xff", b"\xff\xd8\xff\xe1\xff\xff", b"RIFF0000WEBP",
                 b"GIF89a", b"\x89PNG\r\n\x1a\n", b"0000ftypavif", b"%PDF"):  # fmt: skip
        assert strip(data) is None, data

"""Takes out of a picture file what does not show: place, camera, owner, history, comments, and the
small preview a camera keeps. The pixels are not touched. The colour profile, the turn a camera
noted and the photographer's copyright line stay.

The same rules as `packages/print/src/strip.ts`, for files that come from an older Studio.
"""

import re
import struct
import zlib
from dataclasses import dataclass

_TURN, _COPYRIGHT = 0x0112, 0x8298
_MAX_COPYRIGHT = 200
_EXIF = b"Exif\0\0"
_BLANK = re.compile(
    r"[\x00-\x20\x7f-\xa0\u00ad\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f"
    r"\u3000\ue000-\uf8ff\ufeff\ufffd]+"
)


class _Unsure(Exception):
    """The file cannot be read well enough to know that nothing is left in it."""


@dataclass
class _Notes:
    turn: int = 1
    copyright: str = ""

    def take(self, tiff: bytes) -> None:
        self.turn = 1
        order = {b"II": "<", b"MM": ">"}.get(tiff[:2])
        if order is None or len(tiff) < 14:
            return
        (at,) = struct.unpack_from(f"{order}I", tiff, 4)
        if at + 2 > len(tiff):
            return
        (count,) = struct.unpack_from(f"{order}H", tiff, at)
        for i in range(count):
            entry = at + 2 + i * 12
            if entry + 12 > len(tiff):
                break
            tag, kind, length = struct.unpack_from(f"{order}HHI", tiff, entry)
            if tag == _TURN:
                (value,) = struct.unpack_from(f"{order}H", tiff, entry + 8)
                self.turn = value if 1 <= value <= 8 else self.turn
            elif tag == _COPYRIGHT and kind == 2:
                start = entry + 8
                if length > 4:
                    (start,) = struct.unpack_from(f"{order}I", tiff, start)
                if start + length <= len(tiff):
                    line = tiff[start : start + min(length, _MAX_COPYRIGHT * 4)]
                    words = _BLANK.sub(" ", line.decode("utf-8", "replace")).strip()
                    self.copyright = words[:_MAX_COPYRIGHT].strip()

    def exif(self) -> bytes:
        """These notes and nothing else; empty when there are none."""
        line = f"{self.copyright}\0".encode()
        entries = []
        if self.turn > 1:
            entries.append((_TURN, 3, 1, self.turn << 16))
        if self.copyright:
            entries.append((_COPYRIGHT, 2, max(len(line), 5), None))
        if not entries:
            return b""
        end = 14 + len(entries) * 12
        out = struct.pack(">2sHIH", b"MM", 42, 8, len(entries))
        for tag, kind, count, value in entries:
            out += struct.pack(">HHII", tag, kind, count, end if value is None else value)
        out += b"\0\0\0\0"
        return out + (line.ljust(5, b"\0") if self.copyright else b"")


def _jpeg(data: bytes) -> bytes:
    notes = _Notes()
    head, out = [data[:2]], []
    at, ended = 2, False
    while at + 1 < len(data):
        if data[at] != 0xFF:
            raise _Unsure
        while data[at + 1] == 0xFF:  # any number of fill bytes may stand before a marker
            at += 1
        marker = data[at + 1]
        if marker == 0xD9:
            out.append(data[at : at + 2])
            ended = True
            break
        end = at + 2 + struct.unpack_from(">H", data, at + 2)[0]
        if marker == 0xDA:
            # The scan runs until the next marker that is not part of it.
            while True:
                end = data.find(b"\xff", end)
                if end < 0 or end + 1 >= len(data):
                    out.append(data[at:])  # cut off before its end: what there is still shows
                    end, ended = len(data), True
                    break
                following = data[end + 1]
                if following == 0xFF:
                    end += 1
                elif following == 0 or 0xD0 <= following <= 0xD7:
                    end += 2
                else:
                    break
            if ended:
                break
        if end > len(data) or end <= at + 3:
            raise _Unsure
        part = data[at:end]
        at = end
        if marker == 0xE0 and part[4:9] == b"JFIF\0" and len(part) >= 18:
            # The density stays; a preview after it does not.
            head.append(part[:2] + b"\0\x10" + part[4:16] + b"\0\0")
            continue
        if marker == 0xE1 and part[4:10] == _EXIF:
            notes.take(part[10:])
        profile = marker == 0xE2 and part[4:16] == b"ICC_PROFILE\0"
        adobe = marker == 0xEE and part[4:9] == b"Adobe"  # how the colours are stored
        if (0xE0 <= marker <= 0xEF or marker == 0xFE) and not profile and not adobe:
            continue
        out.append(part)
    if not out:
        raise _Unsure
    exif = notes.exif()
    if exif:
        head.append(b"\xff\xe1" + struct.pack(">H", 2 + len(_EXIF) + len(exif)) + _EXIF + exif)
    return b"".join(head + out)


_PNG = frozenset(
    b"IHDR PLTE IDAT tRNS gAMA cHRM sRGB iCCP sBIT pHYs bKGD cICP mDCV cLLI acTL fcTL fdAT".split()
)


def _png(data: bytes) -> bytes:
    notes = _Notes()
    out, at = [data[:8]], 8
    while at + 12 <= len(data):
        end = at + 12 + struct.unpack_from(">I", data, at)[0]
        kind = data[at + 4 : at + 8]
        if end > len(data):
            break
        if kind == b"IEND":
            exif = notes.exif()
            if exif:
                body = b"eXIf" + exif
                out.append(struct.pack(">I", len(exif)) + body)
                out.append(struct.pack(">I", zlib.crc32(body)))
            return b"".join([*out, data[at:end]])
        if kind == b"eXIf":
            notes.take(data[at + 8 : end - 4])
        elif kind in _PNG:
            out.append(data[at:end])
        at = end
    raise _Unsure


_WEBP = frozenset((b"VP8X", b"VP8 ", b"VP8L", b"ALPH", b"ANIM", b"ANMF", b"ICCP"))


def _webp(data: bytes) -> bytes:
    notes = _Notes()
    out: list[bytes] = []
    extended, at = None, 12
    while at + 8 <= len(data):
        kind = data[at : at + 4]
        length = struct.unpack_from("<I", data, at + 4)[0]
        if at + 8 + length > len(data):
            raise _Unsure
        body = data[at + 8 : at + 8 + length]
        if kind == b"EXIF":
            notes.take(body.removeprefix(_EXIF))
        elif kind in _WEBP:
            if kind == b"VP8X":
                extended = len(out)
            out.append(data[at : at + 8] + body + b"\0" * (length % 2))
        at += 8 + length + length % 2
    if not out:
        raise _Unsure
    if extended is not None:
        exif = notes.exif()
        part = bytearray(out[extended])
        part[8] = part[8] & ~0x0C | (0x08 if exif else 0)  # two flags: Exif and XMP follow
        out[extended] = bytes(part)
        if exif:
            out.append(b"EXIF" + struct.pack("<I", len(exif)) + exif + b"\0" * (len(exif) % 2))
    whole = b"".join(out)
    return b"RIFF" + struct.pack("<I", len(whole) + 4) + b"WEBP" + whole


def _gif(data: bytes) -> bytes:
    def colours(flags: int) -> int:
        return 3 << ((flags & 7) + 1) if flags & 0x80 else 0

    def blocks(at: int) -> int:
        while data[at]:
            at += data[at] + 1
        return at + 1

    at = 13 + colours(data[10])
    out = [data[:at]]
    while True:
        kind = data[at]
        if kind == 0x3B:
            return b"".join([*out, data[at : at + 1]])
        kept = True
        if kind == 0x2C:
            end = blocks(at + 10 + colours(data[at + 9]) + 1)
        elif kind == 0x21:
            end = blocks(at + 2)
            # Of what programs add, only how often it repeats and its colour profile are needed.
            programs = (b"NETSCAPE2.0", b"ANIMEXTS1.0", b"ICCRGBG1012")
            label = data[at + 1]
            kept = label in (0xF9, 0x01) or (label == 0xFF and data[at + 3 : at + 14] in programs)
        else:
            raise _Unsure
        if kept:
            out.append(data[at:end])
        at = end


def _boxes(data: bytes | bytearray, at: int, to: int) -> list[tuple[bytes, int, int]]:
    """Kind, begin of the content and end of each box."""
    out = []
    while at + 8 <= to:
        size, kind = struct.unpack_from(">I4s", data, at)
        body = at + 8
        if size == 1:
            size, body = struct.unpack_from(">Q", data, at + 8)[0], at + 16
        elif size == 0:
            size = to - at
        end = at + size
        if end > to or end < body:
            raise _Unsure
        out.append((kind, body, end))
        at = end
    return out


def _avif(source: bytes) -> bytes:
    """AVIF points into itself by position, so the notes are blanked where they stand."""
    data = bytearray(source)

    def blank(start: int, end: int) -> None:
        if start < 0 or end > len(data):
            raise _Unsure
        data[start:end] = bytes(end - start)

    def only(boxes: list[tuple[bytes, int, int]], kind: bytes) -> tuple[int, int]:
        for found, body, end in boxes:
            if found == kind:
                return body, end
        raise _Unsure

    top = _boxes(data, 0, len(data))
    for kind, body, end in top:
        if kind in (b"free", b"skip", b"uuid"):
            blank(body, end)
    meta, meta_end = only(top, b"meta")
    inside = _boxes(data, meta + 4, meta_end)
    info, info_end = only(inside, b"iinf")
    at, places_end = only(inside, b"iloc")
    notes = set()
    for kind, body, _ in _boxes(data, info + (8 if data[info] else 6), info_end):
        if kind != b"infe":
            continue
        version = data[body]
        if version < 2:
            raise _Unsure
        wide = 2 if version == 2 else 4
        where = body + 4 + wide + 2
        if bytes(data[where : where + 4]) in (b"Exif", b"mime", b"uri "):
            notes.add(int.from_bytes(data[body + 4 : body + 4 + wide]))
            data[where : where + 4] = b"skip"
    if not notes:
        return bytes(data)

    version, sizes, more = data[at], data[at + 4], data[at + 5]
    at += 6

    def read(size: int) -> int:
        nonlocal at
        at += size
        return int.from_bytes(data[at - size : at])

    wide = 2 if version < 2 else 4
    for _ in range(read(wide)):
        ident = read(wide)
        method = read(2) & 15 if version else 0
        read(2)
        base = read(more >> 4)
        for _ in range(read(2)):
            read(more & 15 if version else 0)
            offset, length = read(sizes >> 4), read(sizes & 15)
            if at > places_end:
                raise _Unsure
            if ident not in notes:
                continue
            if method > 1:
                raise _Unsure
            start = base + offset + (only(inside, b"idat")[0] if method else 0)
            blank(start, start + length if length else len(data))
    return bytes(data)


def strip(data: bytes) -> bytes | None:
    """The picture without its notes, or None when it cannot be read well enough to be sure."""
    try:
        if data[:2] == b"\xff\xd8":
            return _jpeg(data)
        if data[1:4] == b"PNG":
            return _png(data)
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            return _webp(data)
        if data[:4] == b"GIF8":
            return _gif(data)
        if data[4:8] == b"ftyp":
            return _avif(data)
    except (_Unsure, IndexError, struct.error):
        pass  # damaged: it reads past its own end
    return None


def strip_film(source: bytes) -> bytes | None:
    """An MP4 without what a phone writes into it: place, device, time, title. The boxes that hold
    it are blanked where they stand, because the film is found by its position in the file.
    None: the file cannot be read well enough."""
    data = bytearray(source)

    def blank(at: int, to: int, depth: int) -> None:
        for kind, body, end in _boxes(data, at, to):
            if kind in (b"udta", b"meta", b"uuid", b"free", b"skip"):
                start = data.rindex(kind, 0, body)
                data[start : start + 4] = b"free"
                data[body:end] = bytes(end - body)
            elif kind in (b"moov", b"trak") and depth < 2:
                blank(body, end, depth + 1)

    try:
        blank(0, len(data), 0)
    except (_Unsure, struct.error):
        return None
    return bytes(data)

/**
 * Takes out of a picture file what does not show: place, camera, owner, editing history, comments,
 * and the small preview a camera keeps of the whole, uncropped photo. The pixels are not touched.
 * Colour profiles stay, and so does the turn a camera noted, because both change how it looks. The
 * photographer's copyright line stays too: whose photo it is, is not ours to drop.
 */
import { concat } from "./bytes.ts";
import { crc32 } from "./png.ts";

const text = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length));
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The two notes that stay: how the photo has to be turned, and whose it is. */
interface Notes {
  /** 1 to 8, as Exif counts. */
  turn: number;
  copyright: string;
}
const NONE: Notes = { turn: 1, copyright: "" };
const TURN = 0x0112;
const COPYRIGHT = 0x8298;
const MAX_COPYRIGHT = 200;

/** One line of plain text, whatever stood there. */
const plainLine = (bytes: Uint8Array) =>
  [
    ...new TextDecoder()
      .decode(bytes.subarray(0, MAX_COPYRIGHT * 4))
      .replace(/[\p{C}\p{Z}\ufffd]+/gu, " ")
      .trim(),
  ]
    .slice(0, MAX_COPYRIGHT)
    .join("")
    .trim();

/** The notes in the first directory of a TIFF block, as Exif keeps them. */
function notesIn(tiff: Uint8Array): Notes {
  const notes = { ...NONE };
  if (tiff.length < 14) return notes;
  const order = text(tiff, 0, 2);
  if (order !== "II" && order !== "MM") return notes;
  const little = order === "II";
  const view = viewOf(tiff);
  const at = view.getUint32(4, little);
  if (at + 2 > tiff.length) return notes;
  const count = view.getUint16(at, little);
  for (let i = 0; i < count; i++) {
    const entry = at + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    const tag = view.getUint16(entry, little);
    if (tag === TURN) {
      const value = view.getUint16(entry + 8, little);
      if (value >= 1 && value <= 8) notes.turn = value;
    } else if (tag === COPYRIGHT && view.getUint16(entry + 2, little) === 2) {
      const length = view.getUint32(entry + 4, little);
      const start = length > 4 ? view.getUint32(entry + 8, little) : entry + 8;
      if (start + length <= tiff.length) {
        notes.copyright = plainLine(tiff.subarray(start, start + length));
      }
    }
  }
  return notes;
}

/** An Exif block that holds these notes and nothing else, or null when there are none. */
function exifOf({ turn, copyright }: Notes): Uint8Array | null {
  const line = new TextEncoder().encode(`${copyright}\0`);
  const entries: [tag: number, type: number, count: number, value: number][] = [];
  if (turn > 1) entries.push([TURN, 3, 1, turn << 16]);
  if (copyright) entries.push([COPYRIGHT, 2, Math.max(line.length, 5), 0]);
  if (!entries.length) return null;
  const end = 14 + entries.length * 12;
  // A line of up to four bytes would have to stand in the entry itself, so it gets more zeros.
  const out = new Uint8Array(end + (copyright ? Math.max(line.length, 5) : 0));
  const view = viewOf(out);
  view.setUint32(0, 0x4d4d002a);
  view.setUint32(4, 8);
  view.setUint16(8, entries.length);
  for (const [i, [tag, type, count, value]] of entries.entries()) {
    const at = 10 + i * 12;
    view.setUint16(at, tag);
    view.setUint16(at + 2, type);
    view.setUint32(at + 4, count);
    view.setUint32(at + 8, tag === COPYRIGHT ? end : value);
  }
  if (copyright) out.set(line, end);
  return out;
}

interface JpegPart {
  marker: number;
  start: number;
  end: number;
}

/** The parts of a JPEG up to its end mark, or null when it is not one. */
function jpegParts(bytes: Uint8Array): JpegPart[] | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const parts: JpegPart[] = [];
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    // Any number of fill bytes may stand before a marker.
    while (bytes[at + 1] === 0xff) at++;
    const marker = bytes[at + 1]!;
    if (marker === 0xd9) {
      parts.push({ marker, start: at, end: at + 2 });
      return parts;
    }
    if (at + 4 > bytes.length) return null;
    let end = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    if (marker === 0xda) {
      // The scan runs until the next marker that is not part of it.
      while (
        end + 1 < bytes.length &&
        (bytes[end] !== 0xff ||
          bytes[end + 1] === 0 ||
          bytes[end + 1] === 0xff ||
          (bytes[end + 1]! >= 0xd0 && bytes[end + 1]! <= 0xd7))
      ) {
        end++;
      }
      if (end + 1 >= bytes.length) {
        // Cut off before its end: what there is still shows.
        parts.push({ marker, start: at, end: bytes.length });
        return parts;
      }
    }
    if (end > bytes.length || end <= at) return null;
    parts.push({ marker, start: at, end });
    at = end;
  }
  return parts.length ? parts : null;
}

const EXIF = "Exif\0\0";

/** What a file says comes on top of what was given. */
function take(notes: Notes, tiff: Uint8Array) {
  const { turn, copyright } = notesIn(tiff);
  notes.turn = turn;
  if (copyright) notes.copyright = copyright;
}

function stripJpeg(bytes: Uint8Array, notes: Notes): Uint8Array | null {
  const parts = jpegParts(bytes);
  if (!parts) return null;
  const head: Uint8Array[] = [bytes.subarray(0, 2)];
  const out: Uint8Array[] = [];
  for (const { marker, start, end } of parts) {
    const part = bytes.subarray(start, end);
    if (marker === 0xe0 && text(part, 4, 5) === "JFIF\0" && part.length >= 18) {
      // The density stays; a preview after it does not.
      const own = part.slice(0, 18);
      own.set([0, 16], 2);
      own.set([0, 0], 16);
      head.push(own);
      continue;
    }
    if (marker === 0xe1 && text(part, 4, 6) === EXIF) take(notes, part.subarray(10));
    const profile = marker === 0xe2 && text(part, 4, 12) === "ICC_PROFILE\0";
    // Adobe's mark says how the colours are stored.
    const adobe = marker === 0xee && text(part, 4, 5) === "Adobe";
    const note = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (note && !profile && !adobe) continue;
    out.push(part);
  }
  const exif = exifOf(notes);
  if (exif) {
    const length = 2 + EXIF.length + exif.length;
    head.push(new Uint8Array([0xff, 0xe1, length >> 8, length & 255]));
    head.push(new TextEncoder().encode(EXIF), exif);
  }
  return concat([...head, ...out]);
}

const PNG_KEPT = new Set(
  "IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP sBIT pHYs bKGD cICP mDCV cLLI acTL fcTL fdAT".split(
    " ",
  ),
);

function stripPng(bytes: Uint8Array, notes: Notes): Uint8Array | null {
  const view = viewOf(bytes);
  const out: Uint8Array[] = [bytes.subarray(0, 8)];
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) return null;
    const type = text(bytes, at + 4, 4);
    if (type === "eXIf") take(notes, bytes.subarray(at + 8, end - 4));
    else if (type !== "IEND" && PNG_KEPT.has(type)) out.push(bytes.subarray(at, end));
    if (type === "IEND") {
      const exif = exifOf(notes);
      if (exif) {
        const body = concat([new TextEncoder().encode("eXIf"), exif]);
        const chunk = new Uint8Array(body.length + 8);
        viewOf(chunk).setUint32(0, exif.length);
        chunk.set(body, 4);
        viewOf(chunk).setUint32(body.length + 4, crc32(body));
        out.push(chunk);
      }
      return concat([...out, bytes.subarray(at, end)]);
    }
    at = end;
  }
  return null;
}

const WEBP_KEPT = new Set(["VP8X", "VP8 ", "VP8L", "ALPH", "ANIM", "ANMF", "ICCP"]);

function stripWebp(bytes: Uint8Array, notes: Notes): Uint8Array | null {
  const view = viewOf(bytes);
  const out: Uint8Array[] = [];
  let extended: Uint8Array | undefined;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const type = text(bytes, at, 4);
    const length = view.getUint32(at + 4, true);
    const end = at + 8 + length + (length % 2);
    if (at + 8 + length > bytes.length) return null;
    if (type === "EXIF") {
      const body = bytes.subarray(at + 8, at + 8 + length);
      take(notes, text(body, 0, 6) === EXIF ? body.subarray(6) : body);
    } else if (WEBP_KEPT.has(type)) {
      const part = bytes.slice(at, Math.min(end, bytes.length));
      if (type === "VP8X") extended = part;
      out.push(part);
    }
    at = end;
  }
  if (!out.length) return null;
  if (extended) {
    // Two flags say that Exif and XMP follow.
    const exif = exifOf(notes);
    extended[8] = (extended[8]! & ~0x0c) | (exif ? 0x08 : 0);
    if (exif) {
      const chunk = new Uint8Array(8 + exif.length + (exif.length % 2));
      chunk.set(new TextEncoder().encode("EXIF"));
      viewOf(chunk).setUint32(4, exif.length, true);
      chunk.set(exif, 8);
      out.push(chunk);
    }
  }
  const body = concat(out);
  const head = bytes.slice(0, 12);
  viewOf(head).setUint32(4, body.length + 4, true);
  return concat([head, body]);
}

function stripGif(bytes: Uint8Array): Uint8Array | null {
  const colours = (flags: number) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
  let at = 13 + colours(bytes[10] ?? 0);
  const out: Uint8Array[] = [bytes.subarray(0, at)];
  const blocks = (from: number) => {
    let end = from;
    while (end < bytes.length && bytes[end]) end += bytes[end]! + 1;
    return end + 1;
  };
  while (at < bytes.length) {
    const kind = bytes[at];
    if (kind === 0x3b) {
      out.push(bytes.subarray(at, at + 1));
      return concat(out);
    }
    let end: number;
    let kept = true;
    if (kind === 0x2c) end = blocks(at + 10 + colours(bytes[at + 9] ?? 0) + 1);
    else if (kind === 0x21) {
      end = blocks(at + 2);
      const label = bytes[at + 1];
      // Of what programs add, only how often it repeats and its colour profile are needed.
      kept =
        label === 0xf9 ||
        label === 0x01 ||
        (label === 0xff &&
          ["NETSCAPE2.0", "ANIMEXTS1.0", "ICCRGBG1012"].includes(text(bytes, at + 3, 11)));
    } else return null;
    if (end > bytes.length) return null;
    if (kept) out.push(bytes.subarray(at, end));
    at = end;
  }
  return null;
}

interface IsoBox {
  type: string;
  start: number;
  body: number;
  end: number;
}

function isoBoxes(bytes: Uint8Array, from: number, to: number): IsoBox[] | null {
  const view = viewOf(bytes);
  const out: IsoBox[] = [];
  for (let at = from; at + 8 <= to; ) {
    let size = view.getUint32(at);
    let body = at + 8;
    if (size === 1) {
      if (at + 16 > to) return null;
      size = Number(view.getBigUint64(at + 8));
      body = at + 16;
    } else if (size === 0) size = to - at;
    const end = at + size;
    if (end > to || end < body) return null;
    out.push({ type: text(bytes, at + 4, 4), start: at, body, end });
    at = end;
  }
  return out;
}

/** AVIF points into itself by position, so the notes are blanked where they stand. */
function stripAvif(source: Uint8Array): Uint8Array | null {
  const bytes = source.slice();
  const view = viewOf(bytes);
  const top = isoBoxes(bytes, 0, bytes.length);
  const meta = top?.find((b) => b.type === "meta");
  if (!top || !meta) return null;
  for (const box of top) {
    if (["free", "skip", "uuid"].includes(box.type)) bytes.fill(0, box.body, box.end);
  }
  const inside = isoBoxes(bytes, meta.body + 4, meta.end);
  const info = inside?.find((b) => b.type === "iinf");
  const places = inside?.find((b) => b.type === "iloc");
  if (!inside || !info || !places) return null;
  const notes = new Set<number>();
  const entries = isoBoxes(bytes, info.body + (bytes[info.body] ? 8 : 6), info.end);
  if (!entries) return null;
  for (const entry of entries) {
    if (entry.type !== "infe") continue;
    const version = bytes[entry.body]!;
    if (version < 2) return null;
    const id = version === 2 ? view.getUint16(entry.body + 4) : view.getUint32(entry.body + 4);
    const type = entry.body + 4 + (version === 2 ? 2 : 4) + 2;
    if (!["Exif", "mime", "uri "].includes(text(bytes, type, 4))) continue;
    notes.add(id);
    bytes.set([0x73, 0x6b, 0x69, 0x70], type);
  }
  if (!notes.size) return bytes;
  const version = bytes[places.body]!;
  const sizes = [bytes[places.body + 4]! >> 4, bytes[places.body + 4]! & 15];
  const more = [bytes[places.body + 5]! >> 4, version ? bytes[places.body + 5]! & 15 : 0];
  let at = places.body + 6;
  const read = (size: number) => {
    let value = 0;
    for (let i = 0; i < size; i++) value = value * 256 + (bytes[at++] ?? 0);
    return value;
  };
  const items = read(version < 2 ? 2 : 4);
  const data = inside.find((b) => b.type === "idat");
  for (let i = 0; i < items && at < places.end; i++) {
    const id = read(version < 2 ? 2 : 4);
    const method = version ? read(2) & 15 : 0;
    read(2);
    const base = read(more[0]!);
    const extents = read(2);
    for (let e = 0; e < extents && at < places.end; e++) {
      read(more[1]!);
      const offset = read(sizes[0]!);
      const length = read(sizes[1]!);
      if (!notes.has(id)) continue;
      const start = base + offset + (method === 1 ? (data?.body ?? Number.NaN) : 0);
      if (method > 1 || !(start >= 0) || start + length > bytes.length) return null;
      bytes.fill(0, start, start + (length || bytes.length - start));
    }
  }
  return bytes;
}

function strip(bytes: Uint8Array, notes: Notes): Uint8Array | null {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return stripJpeg(bytes, notes);
    if (text(bytes, 1, 3) === "PNG") return stripPng(bytes, notes);
    if (text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 4) === "WEBP") {
      return stripWebp(bytes, notes);
    }
    if (text(bytes, 0, 4) === "GIF8") return stripGif(bytes);
    if (text(bytes, 4, 4) === "ftyp") return stripAvif(bytes);
  } catch {
    // A damaged file reads past its own end.
  }
  return null;
}

/**
 * The picture without its notes, or null when the file cannot be read well enough to be sure. A
 * part cut out of another picture gets the copyright line of that one.
 */
export const stripPicture = (bytes: Uint8Array, copyright = ""): Uint8Array | null =>
  strip(bytes, { ...NONE, copyright });

/** The copyright line that the camera or its owner wrote into a JPEG, PNG or WebP. */
export function copyrightOf(bytes: Uint8Array): string {
  const notes = { ...NONE };
  strip(bytes, notes);
  return notes.copyright;
}

/** What a reader of plain JPEG data, such as a PDF, has to know about one. */
export function jpegFacts(
  bytes: Uint8Array,
): { parts: number; turn: number; profile: boolean } | null {
  const parts = jpegParts(bytes);
  if (!parts) return null;
  const facts = { parts: 0, turn: 1, profile: false };
  for (const { marker, start, end } of parts) {
    const part = bytes.subarray(start, end);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      facts.parts = part[9] ?? 0;
    } else if (marker === 0xe1 && text(part, 4, 6) === EXIF) {
      facts.turn = notesIn(part.subarray(10)).turn;
    } else if (marker === 0xe2 && text(part, 4, 11) === "ICC_PROFILE") facts.profile = true;
  }
  return facts;
}

const FILM_NOTES = new Set(["udta", "meta", "uuid", "free", "skip"]);

/**
 * An MP4 without what a phone writes into it: place, device, time, title. The boxes that hold it
 * are blanked where they stand, because the film is found by its position in the file. The same
 * rules as `strip_film` in backend/app/services/picture_notes.py. Null: it cannot be read.
 */
export function stripFilm(source: Uint8Array): Uint8Array | null {
  if (text(source, 4, 4) !== "ftyp") return null;
  const bytes = source.slice();
  const blank = (from: number, to: number, depth: number): boolean => {
    const boxes = isoBoxes(bytes, from, to);
    if (!boxes) return false;
    return boxes.every(({ type, start, body, end }) => {
      if (FILM_NOTES.has(type)) {
        for (let i = 0; i < 4; i++) bytes[start + 4 + i] = "free".charCodeAt(i);
        bytes.fill(0, body, end);
        return true;
      }
      return (type !== "moov" && type !== "trak") || depth > 1 || blank(body, end, depth + 1);
    });
  };
  return blank(0, bytes.length, 0) ? bytes : null;
}

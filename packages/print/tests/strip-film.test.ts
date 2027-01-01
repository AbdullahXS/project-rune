import { expect, it } from "vitest";
import { stripFilm } from "../src/index.ts";

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
function box(kind: string, ...inside: Uint8Array[]): Uint8Array {
  const size = inside.reduce((sum, b) => sum + b.length, 8);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set(bytes(kind), 4);
  let at = 8;
  for (const part of inside) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
const text = (data: Uint8Array) => String.fromCharCode(...data);
const PLACE = box("\xa9xyz", bytes("+48.8584+002.2945/"));
const join = (...parts: Uint8Array[]) => box("skip", ...parts).slice(8);

it("blanks where and with what it was filmed, and moves nothing", () => {
  const header = box("ftyp", bytes("isom\0\0\x02\0isomavc1"));
  const track = box("trak", box("tkhd", bytes("track")), box("udta", bytes("Lens")));
  const movie = box("moov", box("mvhd", bytes("movie")), track, box("udta", PLACE));
  const frames = box("mdat", bytes("udta pictures"));
  const film = join(header, movie, box("uuid", bytes("Editing history")), frames);
  const before = film.slice();
  const clean = stripFilm(film)!;
  expect(film).toEqual(before);
  expect(clean).toHaveLength(film.length);
  for (const note of ["48.8584", "Lens", "history"]) expect(text(clean)).not.toContain(note);
  for (const kept of ["movie", "track", "udta pictures"]) expect(text(clean)).toContain(kept);
  expect(clean.slice(-frames.length)).toEqual(frames);
});

it("reads a box that is longer than 4 GB would allow, and the last one without a length", () => {
  const long = box("udta", new Uint8Array(8), PLACE);
  const view = new DataView(long.buffer);
  view.setUint32(0, 1);
  view.setUint32(12, long.length);
  const open = box("mdat", bytes("pictures"));
  new DataView(open.buffer).setUint32(0, 0);
  const clean = stripFilm(join(box("ftyp", bytes("isom")), box("moov", long), open))!;
  expect(text(clean)).not.toContain("48.8584");
  expect(text(clean)).toContain("pictures");
});

it("says when it cannot read the film", () => {
  const broken = box("ftyp", bytes("isom"));
  const cut = join(broken, box("moov", box("udta", PLACE))).slice(0, -6);
  expect(stripFilm(cut)).toBeNull();
  expect(stripFilm(bytes("not a film at all"))).toBeNull();
});

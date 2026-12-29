// @vitest-environment node
import { describe, expect, it } from "vitest";
import { withoutNotes } from "./notes.ts";

const bytes = (...parts: (string | number[] | Uint8Array)[]) => {
  const all = parts.map((p) =>
    typeof p === "string" ? Uint8Array.from(p, (c) => c.charCodeAt(0)) : Uint8Array.from(p),
  );
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const u32 = (...values: number[]) => {
  const out = new Uint8Array(values.length * 4);
  for (const [i, v] of values.entries()) new DataView(out.buffer).setUint32(i * 4, v);
  return out;
};
const box = (type: string, ...inside: (string | number[] | Uint8Array)[]) => {
  const body = bytes(...inside);
  return bytes(u32(body.length + 8), type, body);
};
const PLACE = "+52.5200+013.4050/";

/** A track with two chunks: one with two samples, one with one. */
const track = (kind: string, offsets: number[], size: number, ...more: Uint8Array[]) =>
  box(
    "trak",
    box("tkhd", "turned"),
    ...more,
    box(
      "mdia",
      box("hdlr", u32(0, 0), kind, u32(0, 0, 0)),
      box(
        "minf",
        box(
          "stbl",
          box("stsc", u32(0, 2, 1, 2, 1, 2, 1, 1)),
          box("stsz", u32(0, size, 3)),
          box("stco", u32(0, 2, ...offsets)),
        ),
      ),
    ),
  );

const SAMPLES = 16;
function film(kinds: string[], ...more: Uint8Array[]) {
  const head = box("ftyp", "qt  ", u32(0));
  const start = head.length + 8;
  // Per track two samples together, then one: "vide0vide0", …
  const media = bytes(
    ...kinds.map((k) => `${k}-A-${PLACE}`.slice(0, SAMPLES).padEnd(SAMPLES * 2, k)),
    ...kinds.map((k) => k.repeat(4)),
  );
  const offsets = kinds.map((_, i) => [
    start + i * SAMPLES * 2,
    start + kinds.length * SAMPLES * 2 + i * SAMPLES,
  ]);
  const moov = box(
    "moov",
    box("mvhd", "length"),
    ...kinds.map((k, i) => track(k, offsets[i] as number[], SAMPLES)),
    ...more,
  );
  return bytes(head, box("mdat", media), moov);
}
const file = (data: Uint8Array, name = "a.mov") => new File([data as BlobPart], name);
const read = async (f: File) =>
  new TextDecoder("latin1").decode(new Uint8Array(await f.arrayBuffer()));

const NOTES = box(
  "udta",
  box("\u00a9xyz", PLACE),
  box("\u00a9mod", "Pat's phone"),
  box("cprt", "(c) Pat"),
);
const KEYS = box("meta", box("keys", "com.apple.quicktime.location.ISO6709"), PLACE);

describe("notes in files from this computer", () => {
  it("takes the place and the device out of a film, and moves nothing", async () => {
    const before = film(["vide", "soun"], NOTES, KEYS);
    const { file: after, unsure } = await withoutNotes(
      file(bytes(before, box("uuid", "0123456789abcdef", PLACE))),
    );
    const text = await read(after);
    expect(unsure).toBe(false);
    expect(after.size).toBe(before.length + 8 + 16 + PLACE.length);
    expect(text).not.toContain("+013");
    expect(text).not.toContain("Pat's phone");
    expect(text).toContain("(c) Pat");
    expect(text).toContain("turned");
    // What is seen and heard is where it was.
    const media = new TextDecoder("latin1").decode(before).indexOf("mdat");
    const long = 8 + SAMPLES * 6;
    expect(text.slice(media, media + long)).toBe(
      new TextDecoder("latin1").decode(before).slice(media, media + long),
    );
  });

  it("empties what a camera measured beside the film", async () => {
    const before = film(["vide", "gpmd"]);
    expect(await read(file(before))).toContain("gpmd-A-+52");
    const { file: after, unsure } = await withoutNotes(file(before));
    const text = await read(after);
    expect(unsure).toBe(false);
    expect(after.size).toBe(before.length);
    expect(text).not.toContain("gpmd");
    expect(text).toContain("vide-A-");
    expect(text.match(/vide/g)?.length).toBe((await read(file(before))).match(/vide/g)?.length);
  });

  it("leaves the title of a song", async () => {
    const song = film(["soun"], box("udta", box("meta", "Title of the song"), box("loci", PLACE)));
    const text = await read((await withoutNotes(file(song, "a.m4a"))).file);
    expect(text).toContain("Title of the song");
    expect(text).not.toContain(PLACE);
  });

  it("says so when it cannot be sure, and leaves the file alone", async () => {
    const cut = film(["vide", "gpmd"], NOTES).slice(0, -20);
    for (const [data, name] of [
      [cut, "a.mp4"],
      [bytes("II*\0", u32(8)), "Photo.TIF"],
      [bytes([0xff, 0xd8, 0xff, 0xe1, 0xff]), "a.jpg"],
    ] as const) {
      const given = file(data, name);
      expect(await withoutNotes(given), name).toEqual({ file: given, unsure: true });
    }
    const contract = file(bytes("%PDF-1.7"), "Contract.pdf");
    expect(await withoutNotes(contract)).toEqual({ file: contract, unsure: false });
  });

  it("takes the notes out of a photo", async () => {
    const exif = bytes("Exif\0\0MM\0*", u32(8), [0, 0], PLACE);
    const photo = bytes(
      [0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2],
      exif,
      [0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9],
    );
    const { file: after, unsure } = await withoutNotes(file(photo, "a.jpg"));
    expect(unsure).toBe(false);
    expect(await read(after)).not.toContain("+52");
    expect(after.name).toBe("a.jpg");
  });
});

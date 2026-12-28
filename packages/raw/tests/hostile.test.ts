import { describe, expect, it } from "vitest";
import { openRaw, RawError } from "../src/index.ts";
import { dice, makeDng, text } from "./make.ts";

const W = 64;
const H = 48;
const samples = Uint16Array.from({ length: W * H }, (_, i) => (i * 37) % 4096);
const files = {
  plain: makeDng({ width: W, height: H, samples, bits: 12 }),
  tiles: makeDng({ width: W, height: H, samples, bits: 12, jpeg: 1, tile: [16, 16] }),
};

/** A photo that fits its own description, or a `RawError`; nothing else may happen. */
function survives(data: Uint8Array): boolean {
  try {
    const p = openRaw(data);
    expect(p.samples.length).toBe(p.width * p.height * p.planes);
    expect(p.active.x + p.active.width).toBeLessThanOrEqual(p.width);
    expect(p.active.y + p.active.height).toBeLessThanOrEqual(p.height);
    expect(p.white).toBeGreaterThan(Math.max(...p.black.values));
    return true;
  } catch (e) {
    if (!(e instanceof RawError)) throw e;
    return false;
  }
}

/** The start of each maker's file, in front of a list of tags that a DNG would have. */
function dressed(from: Uint8Array, make: string): Uint8Array {
  const out = from.slice();
  const v = new DataView(out.buffer);
  const n = v.getUint16(8, true);
  for (let i = 0; i < n; i++) {
    const e = 10 + i * 12;
    const tag = v.getUint16(e, true);
    if (tag === 50706) v.setUint16(e, 50705, true);
    if (tag !== 271) continue;
    v.setUint32(e + 4, make.length + 1, true);
    v.setUint32(e + 8, out.length - 32, true);
  }
  const long = new Uint8Array(out.length + 32);
  long.set(out);
  long.set(text(make), out.length);
  const w = new DataView(long.buffer);
  for (let i = 0; i < n; i++) {
    if (w.getUint16(10 + i * 12, true) === 271) w.setUint32(10 + i * 12 + 8, out.length, true);
  }
  return long;
}

describe("damaged and hostile files", () => {
  it("reads the untouched ones", () => {
    for (const f of Object.values(files)) expect(survives(f)).toBe(true);
  });
  it("survives an end at any place", () => {
    for (const f of Object.values(files)) {
      for (let n = 0; n < f.length; n += n < 1200 ? 7 : 113) survives(f.slice(0, n));
    }
  });
  it("keeps what is whole when the end is missing", () => {
    const p = openRaw(files.tiles.slice(0, files.tiles.length * 0.7));
    expect(p.notes[0]).toMatch(/damaged/);
    expect(p.samples[W * 2 + 5]).toBe(samples[W * 2 + 5]);
  });
  it("survives changed bytes, in files of every maker", () => {
    const random = dice(3);
    const makers = ["", "Canon", "NIKON CORPORATION", "SONY", "OLYMPUS", "PENTAX", "Panasonic"];
    for (const f of Object.values(files)) {
      for (const make of makers) {
        const start = make ? dressed(f, make) : f;
        if (make === "Panasonic") start[2] = 0x55;
        for (let round = 0; round < 120; round++) {
          const bad = start.slice();
          const hits = 1 + Math.floor(random() * 6);
          for (let i = 0; i < hits; i++) {
            // Mostly the tags, where a changed number does most.
            const at = Math.floor(random() * (random() < 0.8 ? 600 : bad.length));
            if (at > 3) bad[at] = random() < 0.3 ? 255 : Math.floor(random() * 256);
          }
          survives(bad);
        }
      }
    }
  }, 60_000);
  it("survives noise behind each known beginning", () => {
    const random = dice(11);
    for (const head of ["II*\0", "MM\0*", "IIRO", "IIU\0", "FUJIFILMCCD-RAW 0201"]) {
      for (let round = 0; round < 60; round++) {
        const f = Uint8Array.from({ length: 4000 }, () => Math.floor(random() * 256));
        f.set(text(head).slice(0, -1));
        // Small numbers point into the file more often.
        for (let i = 4; i < 400; i += 4)
          if (random() < 0.7)
            f.set([Math.floor(random() * 256), Math.floor(random() * 16), 0, 0], i);
        survives(f);
      }
    }
  });
  it("does not make room for a huge picture a small file asks for", () => {
    const f = files.plain.slice();
    const v = new DataView(f.buffer);
    for (let i = 0; i < v.getUint16(8, true); i++) {
      const e = 10 + i * 12;
      if ([256, 257].includes(v.getUint16(e, true))) v.setUint32(e + 8, 12000, true);
    }
    expect(() => openRaw(f)).toThrow(/damaged/);
    for (const size of [0, 1, 0xffffffff]) {
      const g = f.slice();
      new DataView(g.buffer).setUint32(10 + 12 + 8, size, true);
      expect(() => openRaw(g)).toThrow(RawError);
    }
  });
  it("stops at lists that point to themselves", () => {
    const f = files.plain.slice();
    const v = new DataView(f.buffer);
    v.setUint32(10 + v.getUint16(8, true) * 12, 8, true);
    expect(survives(f)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import {
  Editor,
  fromPixels,
  fromPixels16,
  type Picture,
  picture,
  pixelLayer,
  Shelf,
  type Store,
} from "../src/index.ts";

const W = 1024;
const H = 512;
const MB = 1024 * 1024;
const all = { x: 0, y: 0, width: W, height: H };
/** Every tile is different, so a mixed-up one is seen. */
const noise = (seed: number) =>
  Uint8ClampedArray.from({ length: W * H * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : (i * 7 + seed * 31 + ((i >> 12) ^ (i >> 9))) & 255,
  );
const layer = (seed: number) => pixelLayer(`L${seed}`, fromPixels(noise(seed), all, 4));

/** Where two rows of numbers differ first; a matcher takes seconds for so many. */
const differ = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : b.length;
};

function disk(limit = 1000 * MB) {
  let data = new Uint8Array(0);
  const counts = { writes: 0, reads: 0 };
  const store: Store = {
    limit,
    write(bytes, at) {
      counts.writes++;
      if (at + bytes.length > data.length) {
        const more = new Uint8Array(at + bytes.length);
        more.set(data);
        data = more;
      }
      data.set(bytes, at);
    },
    read(into, at) {
      counts.reads++;
      into.set(data.subarray(at, at + into.length));
    },
  };
  return { store, counts };
}
function editorOn(p: Picture, store: Store | null, budget: number, room = 1000 * MB) {
  const e = new Editor(p, undefined, "Open", budget);
  e.room = room;
  if (store) e.shelf = new Shelf(store);
  return e;
}
/** Each fill replaces all eight tiles: 2 MB a step. */
const work = (e: Editor, many: number) => {
  for (let i = 1; i <= many; i++) e.fill(`#0000${(i + 16).toString(16)}`);
};
const blue = (e: Editor) => e.render({ x: 700, y: 300, width: 1, height: 1 }, 0)[2];

describe("tiles on the disk", { timeout: 30_000 }, () => {
  it("keep every step where memory alone would let the oldest go", () => {
    const without = editorOn(picture(W, H, [layer(1)]), null, 6 * MB);
    work(without, 12);
    expect(without.history.labels.length).toBeLessThan(8);

    const { store, counts } = disk();
    const e = editorOn(picture(W, H, [layer(1)]), store, 6 * MB);
    work(e, 12);
    expect(e.history.labels).toHaveLength(13);
    expect(e.bytes.history).toBeLessThanOrEqual(8 * MB);
    expect(counts.writes).toBeGreaterThan(0);
    for (let i = 12; i > 0; i--) {
      expect(blue(e)).toBe(i + 16);
      e.undo();
    }
    expect(differ(e.render(all, 0), noise(1))).toBe(-1);
    for (let i = 1; i <= 12; i++) {
      e.redo();
      expect(blue(e)).toBe(i + 16);
    }
  });
  it("hold hidden layers first, and nothing changes for whoever looks", () => {
    const { store } = disk();
    const made = picture(W, H, [
      { ...layer(1), visible: false },
      { ...layer(2), visible: false },
      layer(3),
    ]);
    const e = editorOn(made, store, 100 * MB, 3 * MB);
    e.setLayer(e.active, { opacity: 0.5 }, "Layer");
    expect(e.bytes.picture).toBeLessThanOrEqual(3 * MB);
    const [one, two] = e.picture.root as [string, string];
    e.setLayer(two, { visible: true }, "Layer");
    e.setLayer(e.picture.root[2] as string, { visible: false }, "Layer");
    expect(differ(e.render(all, 0), noise(2))).toBe(-1);
    e.setLayer(two, { visible: false }, "Layer");
    e.setLayer(one, { visible: true }, "Layer");
    expect(differ(e.render(all, 0), noise(1))).toBe(-1);
  });
  it("bring back 16 bits as they were", () => {
    const fine = Uint16Array.from({ length: W * H * 4 }, (_, i) =>
      i % 4 === 3 ? 65535 : (i * 13) & 0xffff,
    );
    const { store } = disk();
    const made = picture(W, H, [pixelLayer("Fine", fromPixels16(fine, all)), layer(2)]);
    const e = editorOn(made, store, 100 * MB, 3 * MB);
    e.setLayer(e.active, { visible: false }, "Layer");
    e.setLayer(e.active, { opacity: 0.5 }, "Layer");
    expect(differ(e.renderFine(all), fine)).toBe(-1);
  });
  it("let the oldest steps go when the disk is full or fails", () => {
    const small = editorOn(picture(W, H, [layer(1)]), disk(3 * MB).store, 6 * MB);
    work(small, 12);
    expect(blue(small)).toBe(28);
    expect(small.history.labels.length).toBeLessThan(13);
    const broken: Store = {
      limit: 1000 * MB,
      write() {
        throw new Error("No space");
      },
      read() {},
    };
    const e = editorOn(picture(W, H, [layer(1)]), broken, 6 * MB);
    work(e, 12);
    expect(blue(e)).toBe(28);
    e.undo();
    expect(blue(e)).toBe(27);
  });
});

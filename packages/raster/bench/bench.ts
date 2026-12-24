/** Prints times for a 24-megapixel picture: `node bench/bench.ts` in this package. */
import {
  BRUSHES,
  type Brush,
  Editor,
  fromPixels,
  neutral,
  newFilter,
  picture,
  pixelLayer,
} from "../src/index.ts";

const [w, h] = [6000, 4000];
const strip = new Uint8ClampedArray(w * 256 * 4);
for (let i = 0; i < strip.length; i++) strip[i] = (i & 3) === 3 ? 255 : (i * 2654435761) >>> 24;
let surface = fromPixels(strip, { x: 0, y: 0, width: w, height: 256 }, 4);
const tiles = new Map(surface.tiles);
for (let y = 256; y < h; y += 256) {
  const rect = { x: 0, y, width: w, height: Math.min(256, h - y) };
  for (const [k, t] of fromPixels(strip.subarray(0, w * rect.height * 4), rect, 4).tiles)
    tiles.set(k, t);
}
surface = { channels: 4, fill: 0, tiles };
const e = new Editor(picture(w, h, [pixelLayer("Photo", surface)]));
const time = (name: string, f: () => void) => {
  const t = performance.now();
  f();
  console.log(name.padEnd(44), `${(performance.now() - t).toFixed(1)} ms`);
};
const view = { x: 0, y: 0, width: 1500, height: 1000 };
time("first view at a quarter, builds small copies", () => e.render(view, 2));
time("the same again", () => e.render(view, 2));
e.addAdjust({ type: "exposure", exposure: 0.5, offset: 0, gamma: 1 });
e.addAdjust(neutral("curves"));
e.addAdjust(neutral("hue"));
time("with three adjustments", () => e.render(view, 2));
e.choose(e.picture.root[0] as string);
for (const size of [40, 200, 1000]) {
  const brush: Brush = { ...(BRUSHES[0] as Brush), size };
  e.strokeStart(brush, { kind: "paint", color: [1, 0, 0] }, { label: "Brush" });
  const times: number[] = [];
  let area = 0;
  e.onDirty = (r) => {
    area = (r?.[0]?.width ?? 0) * (r?.[0]?.height ?? 0);
    const q = r?.[0];
    if (q)
      e.render(
        { x: q.x >> 2, y: q.y >> 2, width: (q.width >> 2) + 1, height: (q.height >> 2) + 1 },
        2,
      );
  };
  for (let i = 0; i < 60; i++) {
    const t = performance.now();
    e.strokeMove([
      { x: 1000 + i * 20, y: 1500 + Math.sin(i / 8) * 300, pressure: 1, tiltX: 0, tiltY: 0 },
    ]);
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  e.onDirty = () => {};
  e.strokeEnd();
  console.log(
    `brush ${size} px: middle ${times[30]?.toFixed(1)} ms, 95 % ${times[57]?.toFixed(1)} ms a move (${area} px)`,
  );
}
const mb = (n: number) => `${(n / 1048576).toFixed(0)} MB`;
console.log(
  "memory",
  Object.entries(e.bytes)
    .map(([k, v]) => `${k} ${mb(v)}`)
    .join(", "),
);
time("select by colour, joined", () =>
  e.wand({ x: 3000, y: 2000 }, { how: "replace", tolerance: 255, contiguous: true, all: false }),
);
time("feather by 50", () => e.changeSelection("feather", 50));
e.selectNone();
time("gaussian blur of 20, view at a quarter", () => {
  e.setFilters(e.active, [{ ...newFilter("gaussian"), radius: 20 } as never]);
  e.render(view, 2);
});
e.undo();
time("flatten at full size", () => e.flatten());
console.log("process", mb(process.memoryUsage().rss));

/** Adobe's DNG, also written by phones, Leica, Pentax, Ricoh and drones. */
import { Bytes, checkSize, RawError } from "../bytes.ts";
import { colourOf } from "../cameras.ts";
import type { ColourInfo, GainMap, LensData, Mosaic, RawPhoto } from "../photo.ts";
import { PART_LOST } from "../photo.ts";
import type { Lists, Tags } from "../tiff.ts";
import { cameraInfo, orientationOf, previewOf, within } from "./shared.ts";
import { readTiles } from "./tiles.ts";

/** Kelvin of the lights EXIF has numbers for. */
const LIGHTS: Record<number, number> = {
  1: 5503,
  2: 4230,
  3: 2856,
  4: 5503,
  9: 5503,
  10: 6504,
  11: 7504,
  12: 6430,
  13: 5000,
  14: 4230,
  15: 3450,
  17: 2856,
  18: 4874,
  19: 6774,
  20: 5503,
  21: 6504,
  22: 7504,
  23: 5003,
  24: 3200,
};

const multiply = (a: number[], b: number[]): number[] =>
  a.map((_, i) => {
    const r = Math.floor(i / 3) * 3;
    const c = i % 3;
    return a[r]! * b[c]! + a[r + 1]! * b[c + 3]! + a[r + 2]! * b[c + 6]!;
  });
const usable = (m: number[]) =>
  m.length === 9 && m.every((v) => Number.isFinite(v) && Math.abs(v) < 100);

function colourInfo(main: Tags, lists: Lists): ColourInfo {
  const scale = main.all(50727, 3);
  const gain = scale.length === 3 && scale.every((v) => v > 0) ? scale : [1, 1, 1];
  const matrices: ColourInfo["matrices"] = [];
  const forward: NonNullable<ColourInfo["forward"]> = [];
  for (const [matrix, light, calibration, back] of [
    [50721, 50778, 50723, 50964],
    [50722, 50779, 50724, 50965],
  ] as const) {
    const kelvin = LIGHTS[main.num(light) ?? 0] ?? (matrix === 50721 ? 6504 : undefined);
    if (!kelvin) continue;
    const m = main.all(matrix, 9);
    if (!usable(m)) continue;
    const c = main.all(calibration, 9);
    const own = usable(c) ? multiply(c, m) : m;
    matrices.push({ kelvin, toCamera: own.map((v, i) => v * gain[Math.floor(i / 3)]!) });
    const f = main.all(back, 9);
    if (usable(f)) forward.push({ kelvin, toXyz: f });
  }
  const neutral = main.all(50728, 3);
  const [r, g, b] = neutral;
  const balance: ColourInfo["balance"] =
    r && g && b && r > 0 && g > 0 && b > 0 ? [g / r, 1, g / b] : null;
  if (!matrices.length) {
    const { make, model } = cameraInfo(lists);
    return colourOf(make, model, balance);
  }
  matrices.sort((x, y) => x.kelvin - y.kelvin);
  forward.sort((x, y) => x.kelvin - y.kelvin);
  return { matrices, balance, ...(forward.length === matrices.length && { forward }) };
}

/** Corrections the camera wants done, always stored with the high byte first. */
export function lensData(data: Uint8Array[]): LensData | null {
  const out: LensData = {};
  for (const bytes of data) {
    try {
      const f = new Bytes(bytes, false);
      const count = f.u32(0);
      let at = 4;
      for (let i = 0; i < Math.min(count, 64); i++) {
        const id = f.u32(at);
        const size = f.u32(at + 12);
        const p = at + 16;
        f.need(p, size);
        at = p + size;
        if (id === 1) {
          const planes = f.u32(p);
          if (planes !== 1 && planes !== 3) continue;
          f.need(p, 4 + planes * 48 + 16);
          const warp = [];
          for (let c = 0; c < planes; c++) {
            const v = Array.from({ length: 6 }, (_, k) => f.f64(p + 4 + (c * 6 + k) * 8));
            warp.push({
              k: v.slice(0, 4) as [number, number, number, number],
              t: v.slice(4) as [number, number],
            });
          }
          const c = p + 4 + planes * 48;
          const centre: [number, number] = [f.f64(c), f.f64(c + 8)];
          const sane = warp.every(
            (w) =>
              Math.abs(w.k[0] - 1) < 0.5 && [...w.k.slice(1), ...w.t].every((v) => Math.abs(v) < 2),
          );
          if (sane && centre.every((v) => v >= 0 && v <= 1)) out.warp = { planes: warp, centre };
        } else if (id === 3) {
          const k = Array.from({ length: 5 }, (_, n) => f.f64(p + n * 8));
          const centre: [number, number] = [f.f64(p + 40), f.f64(p + 48)];
          if (k.every((v) => Math.abs(v) < 20) && centre.every((v) => v >= 0 && v <= 1)) {
            out.vignette = { k: k as [number, number, number, number, number], centre };
          }
        } else if (id === 9) {
          const n = Array.from({ length: 10 }, (_, k) => f.u32(p + k * 4)) as number[];
          const [top, left, bottom, right, plane, planes, rowPitch, colPitch, rows, cols] = n as [
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
          ];
          const mapPlanes = f.u32(p + 72);
          const total = rows * cols * mapPlanes;
          if (!rows || !cols || rows > 512 || cols > 512 || !mapPlanes || mapPlanes > 3) continue;
          if (!rowPitch || !colPitch || rowPitch > 16 || colPitch > 16) continue;
          f.need(p + 76, total * 4);
          const gains = new Float32Array(total);
          for (let k = 0; k < total; k++) {
            const v = f.f32(p + 76 + k * 4);
            gains[k] = v > 0 && v < 64 ? v : 1;
          }
          const map: GainMap = {
            top,
            left,
            bottom,
            right,
            plane,
            planes,
            rowPitch,
            colPitch,
            rows,
            cols,
            mapPlanes,
            gains,
            stepV: f.f64(p + 40),
            stepH: f.f64(p + 48),
            originV: f.f64(p + 56),
            originH: f.f64(p + 64),
          };
          const placed = [map.stepV, map.stepH, map.originV, map.originH];
          if (!placed.every((v) => v >= 0 && v <= 1)) continue;
          out.gainMaps ??= [];
          if (out.gainMaps.length < 8) out.gainMaps.push(map);
        }
      }
    } catch {
      // A list that is cut short: what was read before counts.
    }
  }
  return Object.keys(out).length ? out : null;
}

export function readDng(lists: Lists): RawPhoto {
  const { main, all } = lists;
  const raws = all.filter((l) => [32803, 34892].includes(l.num(262) ?? 0));
  const area = (l: Tags) => (l.num(256) ?? 0) * (l.num(257) ?? 0);
  // Reduced copies and depth maps are marked; the whole picture has kind 0.
  const whole = raws.filter((l) => (l.num(254) ?? 0) === 0);
  const raw = (whole.length ? whole : raws).sort((a, b) => area(b) - area(a))[0];
  if (!raw) throw new RawError("This DNG holds no RAW picture.");
  const width = raw.num(256) ?? 0;
  const height = raw.num(257) ?? 0;
  const planes = raw.num(277) ?? 1;
  if (planes !== 1 && planes !== 3) throw new RawError("This DNG has a sensor Rune does not know.");
  checkSize(width, height, planes, main.file.length);
  const bits = raw.num(258) ?? 16;
  if (raw.num(339) === 3)
    throw new RawError("This DNG holds floating-point numbers, which Rune cannot read yet.");
  if (bits < 8 || bits > 16) throw new RawError("This RAW file uses an unknown sample size.");
  if (raw.num(284) === 2)
    throw new RawError("This DNG stores its colours apart, which Rune cannot read.");

  const area4 = raw.all(50829, 4);
  const [top, left, bottom, right] =
    area4.length === 4 ? (area4 as [number, number, number, number]) : [0, 0, height, width];
  const inner = within(
    { x: left, y: top, width: right - left, height: bottom - top },
    width,
    height,
  );

  let mosaic: Mosaic | null = null;
  if (planes === 1 && raw.num(262) === 32803) {
    const [h, w] = raw.all(33421, 2) as [number?, number?];
    const cells = raw.all(33422, 64);
    const kinds = raw.all(50710, 4);
    if (!w || !h || cells.length !== w * h || w > 8 || h > 8) {
      throw new RawError("This DNG has a sensor Rune does not know.");
    }
    if (![2, 6].includes(w) || h !== w)
      throw new RawError("This DNG has a sensor Rune does not know.");
    const plane = kinds.length === 3 ? kinds : [0, 1, 2];
    const colours = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // The pattern is told from the picture's corner; here it starts at the sensor's.
        const from = ((((y - inner.y) % h) + h) % h) * w + ((((x - inner.x) % w) + w) % w);
        const c = plane.indexOf(cells[from]!);
        if (c < 0) throw new RawError("This DNG has a sensor Rune does not know.");
        colours[y * w + x] = c;
      }
    }
    mosaic = { width: w, height: h, colours };
  }

  const steps = raw.all(50712, 65536);
  const table = steps.length > 1 ? Uint16Array.from(steps, (v) => Math.min(v, 65535)) : null;
  const { samples, complete } = readTiles(raw, { width, height, planes, bits, table });

  const [bh = 1, bw = 1] = raw.all(50713, 2);
  const levels = raw.all(50714, 256);
  let black: RawPhoto["black"];
  if (planes === 3) {
    const v = [0, 1, 2].map((c) => levels[levels.length >= 3 ? c : 0] ?? 0);
    black = { width: 3, height: 1, values: Float64Array.from(v) };
  } else if (bw >= 1 && bh >= 1 && bw <= 8 && bh <= 8 && levels.length >= bw * bh) {
    const values = new Float64Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const from = ((((y - inner.y) % bh) + bh) % bh) * bw + ((((x - inner.x) % bw) + bw) % bw);
        values[y * bw + x] = levels[from]!;
      }
    }
    black = { width: bw, height: bh, values };
  } else black = { width: 1, height: 1, values: Float64Array.of(levels[0] ?? 0) };
  for (const tag of [50715, 50716]) {
    const more = raw.all(tag, 20000);
    if (!more.length) continue;
    const mean = more.reduce((a, v) => a + v, 0) / more.length;
    black.values.forEach((v, i) => {
      black.values[i] = v + mean;
    });
  }

  const origin = raw.all(50719, 2);
  const size = raw.all(50720, 2);
  const active =
    origin.length === 2 && size.length === 2
      ? within(
          { x: inner.x + origin[0]!, y: inner.y + origin[1]!, width: size[0]!, height: size[1]! },
          width,
          height,
        )
      : inner;
  const lists3 = [51008, 51009, 51022].flatMap((tag) => {
    const e = raw.get(tag);
    return e ? [main.file.part(e.at, e.count)] : [];
  });
  const lens = lensData(lists3);
  if (lens) lens.area = inner;
  const baseline = main.num(50730) ?? 0;
  const camera = cameraInfo(lists);
  if (!camera.model) camera.model = main.text(50708);
  return {
    width,
    height,
    samples,
    planes,
    mosaic,
    active,
    black,
    white: raw.num(50717) ?? (table ? table[table.length - 1]! : 2 ** bits - 1),
    camera,
    colour: colourInfo(main, lists),
    orientation: orientationOf(main),
    baseline: Math.abs(baseline) <= 8 ? baseline : 0,
    lens,
    preview: previewOf(main.file, all),
    notes: complete ? [] : [PART_LOST],
  };
}

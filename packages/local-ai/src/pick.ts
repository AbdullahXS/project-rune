/** Selects the thing under a click, with a small Segment Anything model (SlimSAM). */
import { LocalAiError } from "./errors.ts";
import { type Field, field, type Pixels, planes } from "./pixels.ts";
import { floats, longs, type Net, sane, type Tensor } from "./runtime.ts";

/** Longest side the encoder sees, and the side of the masks it answers with. */
const SEEN = 1024;
const MASK = 256;

export interface Point {
  /** Share of the picture's width and height. */
  x: number;
  y: number;
  /** False takes away what is there. */
  add: boolean;
}

/** The picture as the decoder needs it; made once, used for every click. */
export interface Look {
  width: number;
  height: number;
  tensors: Record<string, Tensor>;
}

export async function look(encoder: Net, picture: Pixels): Promise<Look> {
  // Small pictures are enlarged: the model expects things at the size they have at 1024.
  const k = SEEN / Math.max(picture.width, picture.height);
  const width = Math.max(1, Math.round(picture.width * k));
  const height = Math.max(1, Math.round(picture.height * k));
  const small = planes(picture, [width, height], [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
  const input = new Float32Array(SEEN * SEEN * 3);
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < height; y++) {
      const from = (c * height + y) * width;
      input.set(small.subarray(from, from + width), (c * SEEN + y) * SEEN);
    }
  }
  const tensors = await encoder.run({
    [encoder.inputs[0] as string]: floats(input, [1, 3, SEEN, SEEN]),
  });
  for (const t of Object.values(tensors))
    if (!sane(t.data as Float32Array)) throw new LocalAiError("failed");
  return { width, height, tensors };
}

export interface Guess {
  mask: Field;
  /** The model's own estimate of how well the mask fits, 0 to 1. */
  score: number;
  /** Share of the picture. */
  area: number;
}

/** Up to three answers, from a part to the whole; `best` is the one to show first. */
export async function pick(
  decoder: Net,
  seen: Look,
  points: readonly Point[],
): Promise<{ guesses: Guess[]; best: number }> {
  if (!points.some((p) => p.add)) return { guesses: [], best: -1 };
  const at = new Float32Array(points.length * 2);
  for (const [i, p] of points.entries()) {
    at[i * 2] = p.x * seen.width;
    at[i * 2 + 1] = p.y * seen.height;
  }
  const out = await decoder.run({
    ...seen.tensors,
    input_points: floats(at, [1, 1, points.length, 2]),
    input_labels: longs(
      points.map((p) => (p.add ? 1 : 0)),
      [1, 1, points.length],
    ),
  });
  const masks = out.pred_masks?.data;
  const scores = out.iou_scores?.data;
  if (!(masks instanceof Float32Array) || !(scores instanceof Float32Array))
    throw new LocalAiError("failed");
  const w = Math.max(1, Math.round((seen.width / SEEN) * MASK));
  const h = Math.max(1, Math.round((seen.height / SEEN) * MASK));
  const guesses: Guess[] = [];
  for (let k = 0; k < scores.length; k++) {
    const mask = field(w, h);
    let sum = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = 1 / (1 + Math.exp(-(masks[(k * MASK + y) * MASK + x] as number)));
        mask.data[y * w + x] = v;
        sum += v;
      }
    }
    guesses.push({ mask: tidy(mask, points), score: scores[k] as number, area: sum / (w * h) });
  }
  guesses.sort((a, b) => a.area - b.area);
  let best = 0;
  for (const [i, g] of guesses.entries()) if (g.score > (guesses[best] as Guess).score) best = i;
  return { guesses, best };
}

/** Keeps the parts that hold a click or are not much smaller; crumbs elsewhere go, and small holes. */
function tidy(mask: Field, points: readonly Point[]): Field {
  const { width: w, height: h, data } = mask;
  const label = new Int32Array(w * h).fill(-1);
  const parts: { size: number; on: boolean; edge: boolean }[] = [];
  const stack: number[] = [];
  for (let s = 0; s < label.length; s++) {
    if (label[s] !== -1) continue;
    const on = (data[s] as number) >= 0.5;
    const id = parts.length;
    const part = { size: 0, on, edge: false };
    parts.push(part);
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop() as number;
      part.size++;
      const x = i % w;
      const y = (i - x) / w;
      if (!x || !y || x === w - 1 || y === h - 1) part.edge = true;
      for (const j of [
        x ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        y ? i - w : -1,
        y < h - 1 ? i + w : -1,
      ]) {
        if (j < 0 || label[j] !== -1 || (data[j] as number) >= 0.5 !== on) continue;
        label[j] = id;
        stack.push(j);
      }
    }
  }
  const largest = Math.max(0, ...parts.filter((p) => p.on).map((p) => p.size));
  const clicked = new Set(
    points.map((p) => {
      const x = Math.min(w - 1, Math.max(0, Math.floor(p.x * w)));
      const y = Math.min(h - 1, Math.max(0, Math.floor(p.y * h)));
      return label[y * w + x] as number;
    }),
  );
  const out = field(w, h);
  for (let i = 0; i < data.length; i++) {
    const id = label[i] as number;
    const part = parts[id] as (typeof parts)[number];
    const v = data[i] as number;
    if (clicked.has(id)) out.data[i] = v;
    else if (part.on) out.data[i] = part.size * 20 < largest ? Math.min(v, 0) : v;
    else out.data[i] = !part.edge && part.size * 400 < largest ? 1 : v;
  }
  return out;
}

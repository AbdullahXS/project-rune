import { type Matrix, maxScale, multiply } from "@rune/motion";
import { union } from "../bounds.ts";
import { gaussian } from "../effects/gaussian.ts";
import { type Box, grow, intersect, transformBox } from "../geometry.ts";
import { COPY } from "../gpu/glsl.ts";
import type { Gpu, Target } from "../gpu/gpu.ts";
import type { Part } from "./sources.ts";

/** Colours a source's coverage and draws it over the target. Gradients are computed in float. */
const PART = `
uniform sampler2D uTex;
uniform int uMode;
uniform float uOpacity;
uniform vec4 uColor;
uniform vec4 uAxis;
uniform int uRadial;
uniform int uStops;
uniform vec4 uStopColor[8];
uniform float uStopAt[8];
uniform int uEdge;
in vec2 vUv;
in vec2 vLocal;
out vec4 o;

vec4 premultiply(vec4 c) { return vec4(c.rgb * c.a, c.a); }

vec4 gradient(vec2 p) {
  float t = uRadial == 1
    ? length(p - uAxis.xy) / max(uAxis.z, 1e-4)
    : dot(p - uAxis.xy, uAxis.zw) / max(dot(uAxis.zw, uAxis.zw), 1e-8);
  vec4 color = premultiply(uStopColor[0]);
  for (int i = 1; i < uStops; i++) {
    float from = uStopAt[i - 1];
    float k = clamp((t - from) / max(uStopAt[i] - from, 1e-5), 0.0, 1.0);
    color = mix(color, premultiply(uStopColor[i]), k);
  }
  return color;
}

void main() {
  vec4 texel = texture(uTex, vUv);
  vec4 color = uMode == 0 ? texel
    : texel.a * (uMode == 1 ? premultiply(uColor) : gradient(vLocal));
  if (uEdge == 1) {
    // Soft edges for a rendered buffer, which has no transparent border of its own.
    vec2 d = min(vUv, 1.0 - vUv) / max(fwidth(vUv), vec2(1e-6));
    color *= clamp(d.x + 0.5, 0.0, 1.0) * clamp(d.y + 0.5, 0.0, 1.0);
  }
  o = color * uOpacity;
}`;

const none = () => new Float32Array(32);

export function drawPart(
  gpu: Gpu,
  out: Target,
  part: Part,
  matrix: Matrix,
  opacity: number,
  edge = false,
  blend: "over" | "add" = "over",
) {
  const { paint } = part;
  const stopColor = none();
  const stopAt = new Float32Array(8);
  const axis = [0, 0, 0, 0];
  let radial = 0;
  let stops = 0;
  if (paint.type === "gradient") {
    const { gradient, box } = paint;
    const sorted = [...gradient.stops].sort((a, b) => a.at - b.at).slice(0, 8);
    stops = sorted.length;
    sorted.forEach((s, i) => {
      stopColor.set(s.color, i * 4);
      stopAt[i] = s.at / 100;
    });
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    if (gradient.type === "radial") {
      radial = 1;
      axis.splice(0, 3, cx, cy, Math.hypot(box.width, box.height) / 2);
    } else {
      // CSS meaning: 0 degrees points up and the line reaches both far corners.
      const a = (gradient.angle * Math.PI) / 180;
      const half = (Math.abs(box.width * Math.sin(a)) + Math.abs(box.height * Math.cos(a))) / 2;
      const dx = Math.sin(a) * half;
      const dy = -Math.cos(a) * half;
      axis.splice(0, 4, cx - dx, cy - dy, dx * 2, dy * 2);
    }
  }
  gpu.quad(
    PART,
    {
      uTex: part.texture,
      uMode: paint.type === "own" ? 0 : paint.type === "tint" ? 1 : 2,
      uOpacity: opacity,
      uColor: paint.type === "tint" ? [...paint.color] : [0, 0, 0, 0],
      uAxis: axis,
      uRadial: radial,
      uStops: stops,
      uStopColor: stopColor,
      uStopAt: stopAt,
      uEdge: edge ? 1 : 0,
    },
    out,
    matrix,
    part.rect,
    blend,
  );
}

/** Buffers come in steps of this many pixels, so changing sizes reuse them. */
const STEP = 64;

/** The pixels of `out` (and `pad` around it) that `box` covers. */
function patch(box: Box, out: Target, pad: number): Box | null {
  const frame = { x: 0, y: 0, width: out.width, height: out.height };
  const cut = intersect(grow(box, pad + 1), grow(frame, pad));
  if (!cut) return null;
  const x = Math.floor(cut.x);
  const y = Math.floor(cut.y);
  return {
    x,
    y,
    width: Math.ceil((cut.x + cut.width - x) / STEP) * STEP,
    height: Math.ceil((cut.y + cut.height - y) / STEP) * STEP,
  };
}

/** Draws into a small buffer of its own, then puts that on `out` at `opacity`. */
function through(
  gpu: Gpu,
  out: Target,
  rect: Box,
  opacity: number,
  draw: (buffer: Target, shift: Matrix) => Target | undefined,
) {
  const buffer = gpu.acquire(rect.width, rect.height);
  gpu.clear(buffer);
  const result = draw(buffer, [1, 0, 0, 1, -rect.x, -rect.y]) ?? buffer;
  const scissor = intersect(rect, { x: 0, y: 0, width: out.width, height: out.height });
  if (scissor) {
    gpu.pass(COPY, { uTex: result.texture, uOpacity: opacity, uOffset: [-rect.x, -rect.y] }, out, {
      blend: "over",
      scissor,
    });
  }
  gpu.release(result);
}

const placed = (matrix: Matrix, part: Part): Matrix =>
  part.matrix ? multiply(matrix, part.matrix) : matrix;

function one(gpu: Gpu, out: Target, part: Part, matrix: Matrix, opacity: number) {
  const own = placed(matrix, part);
  const sigma = ((part.blur ?? 0) * maxScale(matrix)) / 2;
  if (sigma < 0.25) {
    drawPart(gpu, out, part, own, opacity);
    return;
  }
  const rect = patch(transformBox(own, part.rect), out, Math.ceil(sigma * 3));
  if (!rect) return;
  through(gpu, out, rect, opacity, (buffer, shift) => {
    drawPart(gpu, buffer, part, multiply(shift, own), 1);
    const soft = gaussian(gpu, buffer, sigma, "color");
    gpu.release(buffer);
    return soft;
  });
}

/** Draws the parts of one layer: each at its own place, softness and group. */
export function drawParts(gpu: Gpu, out: Target, parts: Part[], matrix: Matrix, opacity: number) {
  for (let i = 0, end = 0; i < parts.length; i = end) {
    const { group, alpha = 1 } = parts[i] as Part;
    for (end = i + 1; end < parts.length && parts[end]?.group === group; end++);
    const run = parts.slice(i, end);
    const each = (target: Target, m: Matrix, shown: number) => {
      for (const part of run) one(gpu, target, part, m, shown * (part.opacity ?? 1));
    };
    if (alpha >= 1 || run.length < 2) {
      each(out, matrix, opacity * alpha);
      continue;
    }
    const boxes = run.map((p) =>
      grow(transformBox(placed(matrix, p), p.rect), (p.blur ?? 0) * maxScale(matrix) * 1.5),
    );
    const rect = patch(union(boxes), out, 0);
    if (!rect) continue;
    through(gpu, out, rect, opacity * alpha, (buffer, shift) => {
      each(buffer, multiply(shift, matrix), 1);
      return undefined;
    });
  }
}

import type { Gpu, Target, TargetKind } from "../gpu/gpu.ts";

/**
 * Gaussian blur that stays smooth at any radius: halve the picture (with a 1-3-3-1 filter) until
 * the blur left to do is a few pixels, blur that with a true kernel, and come back up step by step.
 */
const DOWN = `
uniform sampler2D uTex;
uniform vec2 uSource;
out vec4 o;
void main() {
  vec2 c = gl_FragCoord.xy * 2.0;
  o = 0.25 * (texture(uTex, (c + vec2(-0.75, -0.75)) / uSource)
            + texture(uTex, (c + vec2(0.75, -0.75)) / uSource)
            + texture(uTex, (c + vec2(-0.75, 0.75)) / uSource)
            + texture(uTex, (c + vec2(0.75, 0.75)) / uSource));
}`;

const UP = `
uniform sampler2D uTex;
uniform vec2 uSource;
out vec4 o;
void main() {
  o = texture(uTex, gl_FragCoord.xy * 0.5 / uSource);
}`;

const SEPARABLE = `
uniform sampler2D uTex;
uniform vec2 uSize;
uniform vec2 uDir;
uniform float uCenter;
uniform int uPairs;
uniform float uOffsets[12];
uniform float uWeights[12];
out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy;
  o = texture(uTex, p / uSize) * uCenter;
  for (int i = 0; i < uPairs; i++) {
    vec2 d = uDir * uOffsets[i];
    o += (texture(uTex, (p + d) / uSize) + texture(uTex, (p - d) / uSize)) * uWeights[i];
  }
}`;

/** Kernel weights, two texels per bilinear read. */
export function kernel(sigma: number) {
  const radius = Math.min(23, Math.ceil(sigma * 3));
  const w = Array.from({ length: radius + 2 }, (_, i) =>
    i <= radius ? Math.exp((-i * i) / (2 * sigma * sigma)) : 0,
  );
  const total = w.reduce((sum, v, i) => sum + (i ? 2 * v : v), 0);
  const offsets = new Float32Array(12);
  const weights = new Float32Array(12);
  let pairs = 0;
  for (let i = 1; i <= radius; i += 2) {
    const a = w[i] as number;
    const b = w[i + 1] as number;
    offsets[pairs] = (i * a + (i + 1) * b) / (a + b);
    weights[pairs] = (a + b) / total;
    pairs++;
  }
  return { center: (w[0] as number) / total, pairs, offsets, weights };
}

/** A blurred copy; `input` is left alone. `sigma` is in pixels of `input`. */
export function gaussian(
  gpu: Gpu,
  input: Target,
  sigma: number,
  kind: TargetKind = "color",
): Target {
  const levels = sigma > 6 ? Math.ceil(Math.log2(sigma / 6)) : 0;
  const chain: Target[] = [input];
  for (let i = 0; i < levels; i++) {
    const from = chain[i] as Target;
    const to = gpu.acquire(Math.ceil(from.width / 2), Math.ceil(from.height / 2), kind);
    gpu.pass(DOWN, { uTex: from.texture, uSource: [from.width, from.height] }, to);
    chain.push(to);
  }
  const small = chain[levels] as Target;
  // The halving and doubling already blur by about half a small pixel.
  const rest = Math.sqrt(Math.max(0.09, (sigma / 2 ** levels) ** 2 - (levels ? 0.5 : 0)));
  const k = kernel(rest);
  const uniforms = {
    uCenter: k.center,
    uPairs: k.pairs,
    uOffsets: k.offsets,
    uWeights: k.weights,
  };
  const across = gpu.acquire(small.width, small.height, kind);
  gpu.pass(SEPARABLE, { ...uniforms, uTex: small.texture, uDir: [1, 0] }, across);
  let current = gpu.acquire(small.width, small.height, kind);
  gpu.pass(SEPARABLE, { ...uniforms, uTex: across.texture, uDir: [0, 1] }, current);
  gpu.release(across);
  for (let i = levels - 1; i >= 0; i--) {
    const size = chain[i] as Target;
    const up = gpu.acquire(size.width, size.height, kind);
    gpu.pass(UP, { uTex: current.texture, uSource: [current.width, current.height] }, up);
    gpu.release(current);
    current = up;
  }
  for (const target of chain.slice(1)) gpu.release(target);
  return current;
}

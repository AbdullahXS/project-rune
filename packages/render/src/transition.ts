/** The mix of two clips in a transition. The same pass draws the preview and the export. */
import type { FrameTransition } from "@rune/motion";
import { COLOR } from "./gpu/glsl.ts";
import type { Gpu, Target } from "./gpu/gpu.ts";

const KINDS: Record<FrameTransition["kind"], number> = {
  dissolve: 0,
  dip: 1,
  wipe: 2,
  slide: 3,
  push: 4,
};

const MIX = `
uniform sampler2D uTex;
uniform sampler2D uTo;
uniform vec2 uSize;
uniform vec2 uDir;
uniform vec4 uColor;
uniform int uKind, uAlone;
uniform float uProgress, uSoftness;
out vec4 o;
${COLOR}
// Nothing lies beyond the frame, with half a pixel of soft edge for places between two pixels.
vec4 part(sampler2D tex, vec2 q) {
  vec2 inside = clamp(min(q, uSize - q) + 0.5, 0.0, 1.0);
  return texture(tex, q / uSize) * inside.x * inside.y;
}
void main() {
  vec2 p = gl_FragCoord.xy;
  vec4 a = texelFetch(uTex, ivec2(p), 0);
  vec4 b = texelFetch(uTo, ivec2(p), 0);
  float k = clamp(uProgress, 0.0, 1.0);
  if (uKind == 0) o = mix(a, b, k);
  else if (uKind == 1) {
    vec4 dip = vec4(uColor.rgb * uColor.a, uColor.a) * (uAlone == 1 ? max(a.a, b.a) : mix(a.a, b.a, k));
    o = k < 0.5 ? mix(a, dip, k * 2.0) : mix(dip, b, k * 2.0 - 1.0);
  } else if (uKind == 2) {
    float span = max(abs(uDir.x) * uSize.x + abs(uDir.y) * uSize.y, 1.0);
    float t = dot(p - uSize * 0.5, uDir) / span + 0.5;
    float soft = max(uSoftness, 1.0 / span);
    float edge = k * (1.0 + soft);
    o = mix(a, b, 1.0 - smoothstep(edge - soft, edge, t));
  } else {
    // Just far enough for the frame to be out of sight.
    vec2 way = abs(uDir);
    float far = min(way.x > 1e-4 ? uSize.x / way.x : 1e9, way.y > 1e-4 ? uSize.y / way.y : 1e9);
    vec4 over = part(uTo, p + uDir * far * (1.0 - uProgress));
    vec4 under = uKind == 4 ? part(uTex, p - uDir * far * uProgress) : a;
    o = over + under * (1.0 - over.a);
  }
}`;

/** A new buffer with the mix; the caller releases all three. */
export function mixTransition(gpu: Gpu, from: Target, to: Target, t: FrameTransition): Target {
  const out = gpu.acquire(from.width, from.height);
  gpu.pass(
    MIX,
    {
      uTex: from.texture,
      uTo: to.texture,
      uDir: [Math.cos(t.angle), Math.sin(t.angle)],
      uColor: [...t.color],
      uKind: KINDS[t.kind],
      uAlone: t.from && t.to ? 0 : 1,
      uProgress: t.progress,
      uSoftness: t.softness,
    },
    out,
  );
  return out;
}

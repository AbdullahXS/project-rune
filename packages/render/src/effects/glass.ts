/** The layer's shape as a pane of glass over what is below it. */
import { apply, color, type EffectPass, num, shader } from "./env.ts";
import { gaussian } from "./gaussian.ts";

const PANE = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = vec4(0.0); return; }
  float e = max(1.0, uEdge * 0.08);
  vec2 slope = vec2(height(p + vec2(e, 0.0)) - height(p - vec2(e, 0.0)),
                    height(p + vec2(0.0, e)) - height(p - vec2(0.0, e))) / (2.0 * e) * uEdge;
  // The rounded edge bends what is behind it inwards, blue a little more than red.
  vec2 bend = slope * uBend;
  vec4 back = vec4(
    texture(uBack, (p + bend * 0.94) / uSize).r,
    texture(uBack, (p + bend) / uSize).g,
    texture(uBack, (p + bend * 1.06) / uSize).b,
    texture(uBack, (p + bend) / uSize).a);
  vec3 c = straight(back);
  c = clamp(mix(vec3(luma(c)), c, 1.0 + uSaturation), 0.0, 1.0);
  c = mix(c, uTint.rgb, uTintAmount * uTint.a);
  // Light catches the edge facing it, and a little of it the far side.
  float steep = clamp(length(slope) * 1.2, 0.0, 1.0);
  vec2 out_ = steep > 1e-3 ? -normalize(slope) : vec2(0.0);
  float facing = dot(out_, vec2(cos(uAngle), sin(uAngle)));
  float line = pow(steep, 3.0);
  float shine = (pow(max(facing, 0.0), 3.0) + 0.45 * pow(max(-facing, 0.0), 3.0)) * line
    + 0.07 * steep;
  vec3 lit = toLinear(c);
  lit += max(1.0 - lit, 0.0) * clamp(shine * uRim, 0.0, 1.0);
  float a = max(back.a, clamp(uTintAmount + shine * uRim, 0.0, 1.0)) * src.a;
  o = vec4(toDisplay(lit) * a, a);`,
  `uniform sampler2D uBack, uShape;
uniform float uEdge, uBend, uSaturation, uTintAmount, uRim, uAngle;
uniform vec4 uTint;
float height(vec2 q) {
  float h = clamp((texture(uShape, q / uSize).a - 0.5) * 2.0, 0.0, 1.0);
  return h * (2.0 - h);
}`,
);

export const glass: EffectPass = (env, input, p) => {
  if (!env.backdrop) return input;
  const { gpu } = env;
  const below = env.backdrop();
  const sigma = (num(p, "blur") * env.scale) / 2;
  const frost = sigma > 0.2 ? gaussian(gpu, below, sigma) : below;
  const edge = Math.max(1, num(p, "edge") * env.scale);
  const shape = gaussian(gpu, input, edge / 2.5, "float");
  const out = apply(env, input, PANE, {
    uBack: frost.texture,
    uShape: shape.texture,
    uEdge: edge,
    uBend: num(p, "refraction") * env.scale * 0.5,
    uSaturation: num(p, "saturation"),
    uTint: color(p, "tint"),
    uTintAmount: num(p, "tintAmount"),
    uRim: num(p, "rim"),
    uAngle: (num(p, "angle") * Math.PI) / 180,
  });
  gpu.release(shape);
  if (frost !== below) gpu.release(frost);
  gpu.release(below);
  return out;
};

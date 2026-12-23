/** Colour fields, lens flares and shafts of light. */
import { COLOR, NOISE } from "../gpu/glsl.ts";
import { apply, color, type EffectPass, num, place, point, shader } from "./env.ts";

const FIELD = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec2 q = (p - uOrigin) / uScale / min(uFrame.x, uFrame.y) / uZoom;
  float z = uTime + uSeed * 17.3;
  // Two folds of noise make the colours pour into each other.
  vec2 w = vec2(noise(vec3(q * 1.1, z * 0.6)), noise(vec3(q * 1.1 + 7.3, z * 0.6)));
  vec2 r = q + w * 0.55;
  r += 0.3 * vec2(noise(vec3(r * 1.9 + 3.1, z * 0.8)), noise(vec3(r * 1.9 + 11.9, z * 0.8)));
  float a = smoothstep(-0.3, 0.2, noise(vec3(r * 1.2, z)));
  float b = smoothstep(-0.15, 0.45, noise(vec3(r * 1.1 + 19.7, z * 0.9)));
  float c = smoothstep(0.0, 0.55, noise(vec3(r * 1.4 + 41.3, z * 1.1)));
  // Mixed as displayed: mixing as light turns opposite colours pale.
  vec3 field = mix(uA.rgb, uB.rgb, a);
  field = mix(field, uC.rgb, b);
  field = mix(field, uD.rgb, c * 0.9);
  o = vec4(field * src.a, src.a);`,
  `uniform vec2 uOrigin, uFrame; uniform float uScale, uZoom, uTime, uSeed;
uniform vec4 uA, uB, uC, uD;
${NOISE}`,
);

export const colorField: EffectPass = (env, input, p) =>
  apply(env, input, FIELD, {
    uOrigin: [...env.origin],
    uScale: env.scale,
    uFrame: [env.width, env.height],
    uZoom: num(p, "scale"),
    uTime: env.time * num(p, "speed") + num(p, "evolution"),
    uSeed: num(p, "seed"),
    uA: color(p, "colorA"),
    uB: color(p, "colorB"),
    uC: color(p, "colorC"),
    uD: color(p, "colorD"),
  });

/** Adds light to what is seen over black; where the layer was empty the light gets its own cover. */
const ADD_LIGHT = `
vec4 addLight(vec4 src, vec3 light) {
  vec3 sum = toDisplay(1.0 - (1.0 - min(toLinear(src.rgb), 1.0)) * exp(-light));
  vec3 alone = min(toDisplay(1.0 - exp(-light)), 1.0);
  float a = src.a + (1.0 - src.a) * max(alone.r, max(alone.g, alone.b));
  return vec4(sum, max(a, min(1.0, max(sum.r, max(sum.g, sum.b)) * step(src.a, 0.999))));
}`;

const FLARE = shader(
  `// Distances are in frame heights, from the light.
  vec2 q = (p - uOrigin) / uFrame.y;
  vec2 light = uLight * vec2(uFrame.x / uFrame.y, 1.0);
  vec2 middle = vec2(uFrame.x / uFrame.y, 1.0) * 0.5;
  vec2 v = (q - light) / uSize_;
  float r = length(v);
  float angle = atan(v.y, v.x);
  vec3 tint = toLinear(uTint.rgb);
  // The source: a small hot core and a wide, fading veil.
  vec3 sum = vec3(1.0, 0.96, 0.9) * (0.9 * exp(-r * r / 0.0007) + 0.0016 / (r * r + 0.0016));
  sum += tint * 0.16 * exp(-r * 4.2);
  // Diffraction off the blades: an even number gives that many spikes, an odd one twice as many.
  float spikes = mod(uBlades, 2.0) < 0.5 ? uBlades * 0.5 : uBlades;
  float ray = pow(abs(cos((angle - 0.26) * spikes)), 260.0);
  float fine = noise(vec3(cos(angle) * 23.0, sin(angle) * 23.0, 1.7));
  sum += tint * (ray * 0.5 * exp(-r * 5.0) + max(fine, 0.0) * 0.12 * exp(-r * 9.0));
  // The thin horizontal streak of the front glass.
  sum += vec3(0.45, 0.62, 1.0) * 0.14 * exp(-abs(v.y) * 190.0) * exp(-abs(v.x) * 2.2);
  // A faint rainbow ring around the source.
  float ring = (r - 0.34) / 0.014;
  sum += 0.025 * vec3(exp(-(ring + 0.8) * (ring + 0.8)), exp(-ring * ring),
    exp(-(ring - 0.8) * (ring - 0.8)));
  // Ghosts: images of the aperture, mirrored through the middle of the lens.
  vec2 axis = middle - light;
  for (int i = 0; i < 7; i++) {
    vec3 h = hash3(ivec3(i, 5, 11));
    float at_ = 0.45 + float(i) * 0.24 + h.x * 0.16;
    float size = (0.018 + 0.085 * h.y * h.y) * uSize_;
    vec2 g = q - (light + axis * at_);
    float sector = 6.2831853 / uBlades;
    float a = mod(atan(g.y, g.x) + 0.3, sector) - sector * 0.5;
    float d = length(g) * mix(cos(a) / cos(sector * 0.5), 1.0, 0.25) / size;
    vec3 hue = 0.55 + 0.45 * cos(6.2831853 * (h.z + vec3(0.0, 0.33, 0.67)));
    // Colour fringes: each colour's image is a slightly different size.
    vec3 disc = vec3(
      smoothstep(1.06, 0.9, d * 1.05), smoothstep(1.06, 0.9, d), smoothstep(1.06, 0.9, d * 0.95));
    sum += disc * hue * tint * (0.035 + 0.06 * smoothstep(0.55, 1.0, d))
      * smoothstep(0.02, 0.2, length(axis));
  }
  o = addLight(texelFetch(uTex, ivec2(p), 0), sum * uBrightness * uTint.a);`,
  `uniform vec2 uOrigin, uFrame, uLight; uniform float uSize_, uBrightness, uBlades;
uniform vec4 uTint;
${NOISE}
${ADD_LIGHT}`,
);

export const lensFlare: EffectPass = (env, input, p) => {
  if (num(p, "brightness") <= 0) return input;
  return apply(env, input, FLARE, {
    uOrigin: [...env.origin],
    uFrame: [env.width * env.scale, env.height * env.scale],
    uLight: point(p, "center"),
    uSize_: num(p, "size"),
    uBrightness: num(p, "brightness"),
    uBlades: Math.round(num(p, "blades")),
    uTint: color(p, "tint"),
  });
};

/** The bright parts of the layer, as light, at half size. */
const BRIGHT = `
uniform sampler2D uTex;
uniform vec2 uSource;
uniform float uThreshold;
out vec4 o;
${COLOR}
vec3 bright(vec2 q) {
  vec3 c = texture(uTex, q / uSource).rgb;
  float level = max(c.r, max(c.g, c.b));
  return toLinear(c) * smoothstep(uThreshold - 0.12, uThreshold + 0.06, level);
}
void main() {
  vec2 c = gl_FragCoord.xy * 2.0;
  o = vec4(0.25 * (bright(c + vec2(-0.5)) + bright(c + vec2(0.5, -0.5))
                 + bright(c + vec2(-0.5, 0.5)) + bright(c + vec2(0.5))), 1.0);
}`;

/** Smears away from the source; three rounds of eight taps make 512 even steps. */
const STREAK = `
uniform sampler2D uTex;
uniform vec2 uSize;
uniform vec2 uCenter;
uniform float uStep;
/** How much of the light each step keeps: shafts fade along their length. */
uniform float uKeep;
out vec4 o;
void main() {
  vec2 v = gl_FragCoord.xy - uCenter;
  vec3 sum = vec3(0.0);
  float weight = 1.0, total = 0.0;
  for (int i = 0; i < 8; i++) {
    // Shrinking by a ratio, so the rounds add up with no gaps between their steps.
    sum += texture(uTex, (uCenter + v * exp(-uStep * float(i))) / uSize).rgb * weight;
    total += weight;
    weight *= uKeep;
  }
  o = vec4(sum / total, 1.0);
}`;

const RAYS = shader(
  `vec3 light = texture(uRays, p / uSize).rgb * uGain * toLinear(uTint.rgb) * uTint.a;
  o = addLight(texelFetch(uTex, ivec2(p), 0), light);`,
  `uniform sampler2D uRays; uniform float uGain; uniform vec4 uTint;
${ADD_LIGHT}`,
);

export const godRays: EffectPass = (env, input, p) => {
  const { gpu } = env;
  const length = Math.min(0.95, num(p, "length"));
  if (num(p, "intensity") <= 0 || length <= 0) return input;
  const width = Math.ceil(input.width / 2);
  const height = Math.ceil(input.height / 2);
  let rays = gpu.acquire(width, height, "float");
  gpu.pass(
    BRIGHT,
    { uTex: input.texture, uSource: [input.width, input.height], uThreshold: num(p, "threshold") },
    rays,
  );
  const [x, y] = place(env, point(p, "center")) as [number, number];
  const reach = -Math.log(1 - length);
  for (const step of [reach / 8, reach / 64, reach / 512]) {
    const next = gpu.acquire(width, height, "float");
    const keep = Math.exp((-3.5 * step) / reach);
    gpu.pass(
      STREAK,
      { uTex: rays.texture, uCenter: [x / 2, y / 2], uStep: step, uKeep: keep },
      next,
    );
    gpu.release(rays);
    rays = next;
  }
  const out = apply(env, input, RAYS, {
    uRays: rays.texture,
    uGain: num(p, "intensity"),
    uTint: color(p, "tint"),
  });
  gpu.release(rays);
  return out;
};

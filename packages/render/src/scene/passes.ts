/** Full-screen passes of the scene renderer. Its own buffers have their first row at the bottom. */
import { COLOR } from "../gpu/glsl.ts";

/** The GLSL twin of tone.ts. */
const NEUTRAL = `
const float SHINE = 0.012;
const float START = 0.76;
vec3 neutral(vec3 c) {
  float low = min(c.r, min(c.g, c.b));
  c -= low < 2.0 * SHINE ? low - low * low / (4.0 * SHINE) : SHINE;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < START) return c;
  float d = 1.0 - START;
  float next = 1.0 - d * d / (peak + d - START);
  float g = 1.0 - 1.0 / (0.15 * (peak - next) + 1.0);
  return mix(c * next / peak, vec3(next), g);
}
vec3 inverseNeutral(vec3 c) {
  c = min(c, 0.985);
  float next = max(c.r, max(c.g, c.b));
  if (next >= START) {
    float d = 1.0 - START;
    float peak = d * d / (1.0 - next) - d + START;
    float g = 1.0 - 1.0 / (0.15 * (peak - next) + 1.0);
    c = (c - next * g) / (1.0 - g) * peak / next;
  }
  float low = min(c.r, min(c.g, c.b));
  float before = low < SHINE ? sqrt(max(low, 0.0) * 4.0 * SHINE) : low + SHINE;
  return c + before - low;
}
`;

/** One render, added with its share. */
export const ADD = `
uniform sampler2D uTex;
uniform float uWeight;
out vec4 o;
void main() { o = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0) * uWeight; }`;

/**
 * One render of a lens that blurs, added with its share. Few renders through a wide lens would show
 * as many sharp copies, so each point is spread over the gap to the next copy: by its own distance,
 * and never over something in front of it that is sharper.
 */
export const FILL = `
uniform sampler2D uTex;
uniform highp sampler2D uDepth;
uniform float uWeight;
/* Near, far, 1 / focus, pixels of spread for each 1 / distance. */
uniform vec4 uLens;
/* 1 / distance of the floor, which leaves no depth: at the first corner, and its change across. */
uniform vec3 uFloorAt;
uniform float uReach;
uniform float uTurn;
out vec4 o;
const int TAPS = 16;

float nearness(ivec2 p, ivec2 size) {
  float z = texelFetch(uDepth, p, 0).r * 2.0 - 1.0;
  float inv = (uLens.y + uLens.x - z * (uLens.y - uLens.x)) / (2.0 * uLens.x * uLens.y);
  vec2 uv = (vec2(p) + 0.5) / vec2(size);
  return max(inv, uFloorAt.x + dot(uFloorAt.yz, uv));
}
float spread(float inv) { return min(abs(inv - uLens.z) * uLens.w, uReach); }

void main() {
  ivec2 size = textureSize(uTex, 0), p = ivec2(gl_FragCoord.xy);
  vec4 here = texelFetch(uTex, p, 0);
  float inv = nearness(p, size), own = spread(inv);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float away = sqrt((float(i) + 0.5) / float(TAPS)) * uReach;
    float a = (float(i) + uTurn) * 2.399963 + uTurn * 6.283185;
    ivec2 q = clamp(p + ivec2(round(vec2(cos(a), sin(a)) * away)), ivec2(0), size - 1);
    float other = nearness(q, size);
    float r = spread(other);
    if (other < inv) r = min(r, own);
    if (r < away || r < 0.5) continue;
    float w = uReach * uReach / (float(TAPS) * r * r);
    sum += texelFetch(uTex, q, 0) * w;
    total += w;
  }
  o = (total < 1.0 ? sum + here * (1.0 - total) : sum / total) * uWeight;
}`;

/** What lies behind the glass: the scene so far over the backdrop. */
export const BEHIND = `
uniform sampler2D uTex;
uniform sampler2D uBack;
uniform vec4 uColor;
uniform bool uHasBack;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uTex, p, 0);
  vec4 back = uHasBack ? texelFetch(uBack, p, 0) : vec4(0.0);
  back += uColor * (1.0 - back.a);
  float a = clamp(s.a, 0.0, 1.0);
  o = vec4(max(s.rgb, 0.0) + back.rgb * (1.0 - a), a + back.a * (1.0 - a));
}`;

/** 1 / distance of a render, for glass to tell what is in front of it. */
export const NEARNESS = `
uniform highp sampler2D uDepth;
uniform vec2 uRange;
out vec4 o;
void main() {
  float z = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r * 2.0 - 1.0;
  o = vec4((uRange.y + uRange.x - z * (uRange.y - uRange.x)) / (2.0 * uRange.x * uRange.y));
}`;

/** The layers below, as light that will show as them again. */
export const BACKDROP = `
uniform sampler2D uTex;
out vec4 o;
${COLOR}
${NEUTRAL}
void main() {
  ivec2 size = textureSize(uTex, 0);
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.x, float(size.y) - gl_FragCoord.y), 0);
  o = c.a > 1e-5 ? vec4(inverseNeutral(toLinear(straight(c))) * c.a, c.a) : vec4(0.0);
}`;

/**
 * The averaged light to a display picture, first row at the top. The background goes under it
 * afterwards, so it keeps its exact colour.
 */
export const DEVELOP = `
uniform sampler2D uTex;
uniform vec4 uBackground;
out vec4 o;
${COLOR}
${NEUTRAL}
void main() {
  ivec2 size = textureSize(uTex, 0);
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.x, float(size.y) - gl_FragCoord.y), 0);
  float a = clamp(c.a, 0.0, 1.0);
  vec3 light = c.a > 1e-5 ? neutral(max(c.rgb, 0.0) / c.a) * a : vec3(0.0);
  light += uBackground.rgb * (1.0 - a);
  a += uBackground.a * (1.0 - a);
  o = a > 1e-5 ? vec4(toDisplay(light / a) * a, a) : vec4(0.0);
}`;

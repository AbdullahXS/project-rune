/**
 * Takes the grain out of a traced picture without softening edges: each pass averages 25 pixels
 * ever further apart (Dammertz 2010), as far as they lie on the same surface and differ no more
 * than the grain itself does there (Schied 2017). Colour of surfaces is divided out first, so
 * pictures on them stay sharp.
 */

/** Light without the surface's colour; alpha keeps cover. Second output: how uncertain it is. */
export const SPLIT = `
layout(location = 0) out vec4 oLight;
layout(location = 1) out vec4 oSpread;
uniform sampler2D uLight, uAlbedo;
uniform float uCount;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uLight, p, 0) / uCount, a = texelFetch(uAlbedo, p, 0) / uCount;
  float seen = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) + c.a;
  /* Of the mean, not of one path. */
  float spread = max(a.w - seen * seen, 0.0) / max(uCount - 1.0, 1.0);
  float base = dot(a.rgb, vec3(0.2126, 0.7152, 0.0722));
  oLight = vec4(c.rgb / max(a.rgb, 0.02), c.a);
  oSpread = vec4(spread / max(base * base, 0.0004), spread, 0.0, 1.0);
}`;

export const SMOOTH = `
layout(location = 0) out vec4 oLight;
layout(location = 1) out vec4 oSpread;
uniform sampler2D uLight, uSpread, uPlace;
uniform float uCount, uReach;
const float K[3] = float[3](0.375, 0.25, 0.0625);
float seen(vec4 c) { return dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), size = textureSize(uLight, 0);
  vec4 c = texelFetch(uLight, p, 0), g = texelFetch(uPlace, p, 0) / uCount;
  vec2 own = texelFetch(uSpread, p, 0).xy;
  /* The grain of one pixel is a poor guess of it; its neighbours know better. */
  vec2 near = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    float k = (x == 0 ? 0.5 : 0.25) * (y == 0 ? 0.5 : 0.25);
    near += k * texelFetch(uSpread, clamp(p + ivec2(x, y), ivec2(0), size - 1), 0).xy;
  }
  vec2 most = 3.5 * sqrt(max(near, 0.0)) + 1e-4;
  vec2 slope = vec2(
    texelFetch(uPlace, min(p + ivec2(1, 0), size - 1), 0).w - texelFetch(uPlace, max(p - ivec2(1, 0), ivec2(0)), 0).w,
    texelFetch(uPlace, min(p + ivec2(0, 1), size - 1), 0).w - texelFetch(uPlace, max(p - ivec2(0, 1), ivec2(0)), 0).w
  ) / (2.0 * uCount);
  vec4 sum = c * K[0] * K[0];
  vec2 spread = own * pow(K[0], 4.0);
  float total = K[0] * K[0];
  float lc = seen(c), ln = max(length(g.xyz), 1e-4);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    if (x == 0 && y == 0) continue;
    ivec2 step_ = ivec2(x, y) * int(uReach), q = p + step_;
    if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, size))) continue;
    vec4 d = texelFetch(uLight, q, 0), h = texelFetch(uPlace, q, 0) / uCount;
    float facing = length(g.xyz) < 0.01 && length(h.xyz) < 0.01
      ? 1.0
      : pow(max(dot(g.xyz, h.xyz), 0.0) / (ln * max(length(h.xyz), 1e-4)), 96.0)
        * smoothstep(0.35, 0.05, abs(length(h.xyz) - ln));
    float away = abs(g.w - h.w) / (abs(dot(slope, vec2(step_))) + 0.002 * max(g.w, h.w) + 1e-6);
    float w = K[abs(x)] * K[abs(y)] * facing
      * exp(-min(away, 40.0) * 0.5 - abs(seen(d) - lc) / most.x - abs(d.a - c.a) / most.y);
    sum += d * w;
    spread += texelFetch(uSpread, q, 0).xy * w * w;
    total += w;
  }
  oLight = sum / total;
  oSpread = vec4(spread / (total * total), 0.0, 1.0);
}`;

export const JOIN = `
layout(location = 0) out vec4 oLight;
uniform sampler2D uLight, uAlbedo;
uniform float uCount;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uLight, p, 0);
  oLight = vec4(c.rgb * max(texelFetch(uAlbedo, p, 0).rgb / uCount, 0.02), c.a);
}`;
/** Pixels between the ones averaged, pass by pass. */
export const REACH = [1, 2, 4, 8, 16] as const;

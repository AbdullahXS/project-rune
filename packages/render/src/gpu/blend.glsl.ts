/** The formulas of `../blend.ts`, in the same order as `LAYER_BLEND_MODES`. */
export const BLEND_FUNCTIONS = `
float burn(float b, float s) { return b >= 1.0 ? 1.0 : s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s); }
float dodge(float b, float s) { return b <= 0.0 ? 0.0 : s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s)); }
float screen1(float b, float s) { return b + s - b * s; }
float hardLight(float b, float s) { return s <= 0.5 ? b * 2.0 * s : screen1(b, 2.0 * s - 1.0); }
float softLight(float b, float s) {
  if (s <= 0.5) return b - (1.0 - 2.0 * s) * b * (1.0 - b);
  float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
  return b + (2.0 * s - 1.0) * (d - b);
}
float separable(int mode, float b, float s) {
  switch (mode) {
    case 1: return min(b, s);
    case 2: return b * s;
    case 3: return burn(b, s);
    case 4: return max(b + s - 1.0, 0.0);
    case 5: return max(b, s);
    case 6: return screen1(b, s);
    case 7: return dodge(b, s);
    case 8: return min(b + s, 1.0);
    case 9: return hardLight(s, b);
    case 10: return softLight(b, s);
    case 11: return hardLight(b, s);
    case 12: return s <= 0.5 ? burn(b, 2.0 * s) : dodge(b, 2.0 * s - 1.0);
    case 13: return clamp(b + 2.0 * s - 1.0, 0.0, 1.0);
    case 14: return s <= 0.5 ? min(b, 2.0 * s) : max(b, 2.0 * s - 1.0);
    case 15: return b + s >= 1.0 - 1.5e-3 ? 1.0 : 0.0;
    case 16: return abs(b - s);
    case 17: return b + s - 2.0 * b * s;
    case 18: return max(b - s, 0.0);
    case 19: return s <= 0.0 ? (b <= 0.0 ? 0.0 : 1.0) : min(1.0, b / s);
    default: return s;
  }
}
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 setLum(vec3 c, float l) {
  c += l - lum(c);
  float at = lum(c);
  float low = min(c.r, min(c.g, c.b));
  float high = max(c.r, max(c.g, c.b));
  if (low < 0.0) c = at + (c - at) * at / (at - low);
  if (high > 1.0) c = at + (c - at) * (1.0 - at) / (high - at);
  return c;
}
float sat(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 setSat(vec3 c, float s) {
  float low = min(c.r, min(c.g, c.b));
  float range = max(c.r, max(c.g, c.b)) - low;
  return range > 0.0 ? (c - low) * s / range : vec3(0.0);
}
vec3 blendColor(int mode, vec3 b, vec3 s) {
  if (mode == 20) return setLum(setSat(s, sat(b)), lum(b));
  if (mode == 21) return setLum(setSat(b, sat(s)), lum(b));
  if (mode == 22) return setLum(s, lum(b));
  if (mode == 23) return setLum(b, lum(s));
  return vec3(separable(mode, b.r, s.r), separable(mode, b.g, s.g), separable(mode, b.b, s.b));
}
/* Premultiplied in and out. */
vec4 composite(int mode, vec4 b, vec4 s) {
  if (mode == 0) return s + b * (1.0 - s.a);
  vec3 cb = clamp(straight(b), 0.0, 1.0);
  vec3 cs = clamp(straight(s), 0.0, 1.0);
  return vec4(s.rgb * (1.0 - b.a) + b.rgb * (1.0 - s.a) + s.a * b.a * blendColor(mode, cb, cs),
              s.a + b.a * (1.0 - s.a));
}
`;

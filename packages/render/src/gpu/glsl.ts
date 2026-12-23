/** Shared shader functions. */
export const COLOR = `
vec3 toLinear(vec3 c) {
  c = max(c, 0.0);
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 toDisplay(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 straight(vec4 c) { return c.a > 1e-5 ? c.rgb / c.a : vec3(0.0); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

/** Integer hashing (PCG), so noise is the same on every chip. Gradient noise after Perlin. */
export const NOISE = `
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash3(ivec3 p) {
  return vec3(pcg3d(uvec3(p + 8388608)) >> 8u) / 16777215.0;
}
float gradientDot(ivec3 i, vec3 f, ivec3 o) {
  uint h = pcg3d(uvec3(i + o + 8388608)).x >> 28u;
  vec3 d = f - vec3(o);
  float u = h < 8u ? d.x : d.y;
  float v = h < 4u ? d.y : (h == 12u || h == 14u ? d.x : d.z);
  return ((h & 1u) == 0u ? u : -u) + ((h & 2u) == 0u ? v : -v);
}
/* Perlin noise, about -1 to 1. */
float noise(vec3 p) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  vec3 w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(gradientDot(i, f, ivec3(0, 0, 0)), gradientDot(i, f, ivec3(1, 0, 0)), w.x),
        mix(gradientDot(i, f, ivec3(0, 1, 0)), gradientDot(i, f, ivec3(1, 1, 0)), w.x), w.y),
    mix(mix(gradientDot(i, f, ivec3(0, 0, 1)), gradientDot(i, f, ivec3(1, 0, 1)), w.x),
        mix(gradientDot(i, f, ivec3(0, 1, 1)), gradientDot(i, f, ivec3(1, 1, 1)), w.x), w.y), w.z);
}
float fbm(vec3 p, float octaves) {
  float sum = 0.0, amplitude = 1.0, total = 0.0;
  for (int i = 0; i < 6; i++) {
    float weight = clamp(octaves - float(i), 0.0, 1.0);
    if (weight <= 0.0) break;
    sum += noise(p) * amplitude * weight;
    total += amplitude * weight;
    p = p * 2.03 + vec3(17.3, 5.1, 9.2);
    amplitude *= 0.5;
  }
  return sum / total;
}
`;

/** Copies a same-sized buffer exactly; `uOffset` shifts the pixels read. */
export const COPY = `
uniform sampler2D uTex;
uniform float uOpacity;
uniform vec2 uOffset;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy + uOffset);
  ivec2 size = textureSize(uTex, 0);
  if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, size))) { o = vec4(0.0); return; }
  o = texelFetch(uTex, p, 0) * uOpacity;
}`;

/** Copies the part of a frame that a buffer covers, repeating the frame's edge beyond it. */
export const CROP = `
uniform sampler2D uTex;
uniform vec2 uOffset;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy + uOffset);
  o = texelFetch(uTex, clamp(p, ivec2(0), textureSize(uTex, 0) - 1), 0);
}`;

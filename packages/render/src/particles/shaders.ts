/**
 * One quad per particle, expanded in layer pixels and then taken to the buffer. Below about a pixel
 * a particle keeps that size and fades instead, so it neither flickers nor gains light.
 */
const COMMON = `
uniform vec4 uLinear;
uniform vec2 uOffset;
uniform vec2 uSize;
/* Layer pixels per buffer pixel. */
uniform float uPixel;
in vec2 position;
in vec4 aSpot;
in vec4 aColor;
in vec4 aTail;
out vec2 vAt;
flat out vec4 vColor;
flat out vec4 vShape;

vec2 turned(vec2 p, float angle) {
  float c = cos(angle), s = sin(angle);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
vec4 place(vec2 p) {
  vec2 q = vec2(uLinear.x * p.x + uLinear.z * p.y, uLinear.y * p.x + uLinear.w * p.y) + uOffset;
  return vec4(q / uSize * 2.0 - 1.0, 0.0, 1.0);
}
vec4 painted(float fade) {
  float a = aColor.a * fade;
  return vec4(aColor.rgb * a, a);
}
`;

/** `vShape`: radius, softness, pixel. */
export const CIRCLE_VERTEX = `${COMMON}
uniform float uSoftness;
void main() {
  float r = aSpot.z * 0.5;
  float drawn = max(r, 0.75 * uPixel);
  vAt = (position * 2.0 - 1.0) * (drawn + uPixel);
  vColor = painted(r * r / (drawn * drawn));
  vShape = vec4(drawn, uSoftness, uPixel, 0.0);
  gl_Position = place(aSpot.xy + vAt);
}`;

export const CIRCLE_FRAGMENT = `
in vec2 vAt;
flat in vec4 vColor;
flat in vec4 vShape;
out vec4 o;
void main() {
  float r = vShape.x, px = vShape.z;
  float inner = min(r * (1.0 - vShape.y), r - 0.5 * px);
  o = vColor * (1.0 - smoothstep(inner, r + 0.5 * px, length(vAt)));
}`;

export const SQUARE_VERTEX = `${COMMON}
void main() {
  float r = aSpot.z * 0.5;
  float drawn = max(r, 0.75 * uPixel);
  vAt = (position * 2.0 - 1.0) * (drawn + uPixel);
  vColor = painted(r * r / (drawn * drawn));
  vShape = vec4(drawn, 0.0, uPixel, 0.0);
  gl_Position = place(aSpot.xy + turned(vAt, aSpot.w));
}`;

export const SQUARE_FRAGMENT = `
in vec2 vAt;
flat in vec4 vColor;
flat in vec4 vShape;
out vec4 o;
void main() {
  vec2 d = abs(vAt) - vShape.x;
  float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  o = vColor * clamp(0.5 - sd / vShape.z, 0.0, 1.0);
}`;

/** `vAt`: along the streak from its head, and across it. `vShape`: radius, length, pixel. */
export const STREAK_VERTEX = `${COMMON}
void main() {
  float r = aSpot.z * 0.5;
  float len = length(aTail.xy);
  vec2 way = len > 1e-4 ? aTail.xy / len : vec2(1.0, 0.0);
  float reach = max(r, 0.6 * uPixel) + uPixel;
  vAt = vec2(mix(-reach, len + reach, position.x), (position.y * 2.0 - 1.0) * reach);
  vColor = painted(1.0);
  vShape = vec4(r, len, uPixel, 0.0);
  gl_Position = place(aSpot.xy + way * vAt.x + vec2(-way.y, way.x) * vAt.y);
}`;

export const STREAK_FRAGMENT = `
in vec2 vAt;
flat in vec4 vColor;
flat in vec4 vShape;
out vec4 o;
void main() {
  float len = vShape.y, px = vShape.z;
  float k = len > 1e-4 ? clamp(vAt.x / len, 0.0, 1.0) : 0.0;
  float r = vShape.x * mix(1.0, 0.2, k);
  float drawn = max(r, 0.6 * px);
  float d = length(vec2(vAt.x - k * len, vAt.y)) - drawn;
  float cover = clamp(0.5 - d / px, 0.0, 1.0);
  o = vColor * (cover * r / drawn * mix(1.0, 0.15, k));
}`;

/**
 * Pictures lie in an atlas of 4 columns, each centred in its cell with a clear border around it.
 * `uAspect` is width and height of each as shares of its longer side.
 */
export const ASSET_VERTEX = `${COMMON}
uniform vec2 uAspect[16];
/* Cell, picture inside it, then the atlas, all in texels. */
uniform vec4 uCells;
out vec2 vUv;
void main() {
  int picture = int(aTail.z + 0.5);
  vec2 aspect = uAspect[picture];
  float r = aSpot.z * 0.5;
  float drawn = max(r, 0.75 * uPixel);
  vec2 half_ = drawn * aspect;
  vec2 corner = (position * 2.0 - 1.0) * (half_ + uPixel);
  vec2 cell = vec2(picture % 4, picture / 4) * uCells.x + uCells.x * 0.5;
  vUv = (cell + corner / max(half_, vec2(1e-6)) * aspect * uCells.y * 0.5) / uCells.zw;
  vAt = corner;
  vColor = painted(aspect.x > 0.0 ? r * r / (drawn * drawn) : 0.0);
  vShape = vec4(0.0);
  gl_Position = place(aSpot.xy + turned(corner, aSpot.w));
}`;

export const ASSET_FRAGMENT = `
uniform sampler2D uTex;
in vec2 vUv;
flat in vec4 vColor;
out vec4 o;
void main() {
  // The tint is premultiplied: its colour already holds its opacity.
  o = texture(uTex, vUv) * vColor;
}`;

/**
 * Each drop adds a field that falls to nothing at `uReach` times its radius. Its colour counts by
 * its size (`vShape.y`), or small drops inside a large one would show as spots.
 */
export const DROP_VERTEX = `${COMMON}
uniform float uReach;
/* Radius of the largest drop there can be. */
uniform float uLargest;
void main() {
  float r = aSpot.z * 0.5;
  float drawn = max(r, 0.75 * uPixel);
  float reach = drawn * uReach;
  vAt = (position * 2.0 - 1.0) * reach;
  vColor = vec4(aColor.rgb, aColor.a * r * r / (drawn * drawn));
  float part = r / uLargest;
  vShape = vec4(reach, max(part * part, 0.01), 0.0, 0.0);
  gl_Position = place(aSpot.xy + vAt);
}`;

const FIELD = `
in vec2 vAt;
flat in vec4 vColor;
flat in vec4 vShape;
out vec4 o;
float field() {
  float q = max(1.0 - dot(vAt, vAt) / (vShape.x * vShape.x), 0.0);
  // A drop that has all but faded away stops pulling on the others.
  return q * q * q * min(1.0, vColor.a * 8.0);
}`;

/** Colour weighted by how strong and large each drop is here, and the field itself. */
export const DROP_COLOR = `${FIELD}
void main() {
  float f = field();
  o = vec4(vColor.rgb * vColor.a * f * vShape.y, f);
}`;

export const DROP_OPACITY = `${FIELD}
void main() {
  float f = vColor.a * field();
  o = vec4(f, f * vShape.y, 0.0, 0.0);
}`;

export const LIQUID = `
uniform sampler2D uColor;
uniform sampler2D uOpacity;
/* The field on the surface of a drop on its own. */
uniform float uSurface;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uColor, p, 0);
  float cover = clamp((c.a - uSurface) / max(fwidth(c.a), 1e-6) + 0.5, 0.0, 1.0);
  vec2 weight = texelFetch(uOpacity, p, 0).rg;
  if (cover <= 0.0 || weight.g <= 1e-7) { o = vec4(0.0); return; }
  float alpha = clamp(weight.r / c.a, 0.0, 1.0) * cover;
  o = vec4(clamp(c.rgb / weight.g, 0.0, 1.0) * alpha, alpha);
}`;

/** Added light made a valid premultiplied colour again, covering at least as much as it shines. */
export const LIGHT = `
uniform sampler2D uTex;
out vec4 o;
void main() {
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0);
  vec3 rgb = min(c.rgb, 1.0);
  o = vec4(rgb, max(min(c.a, 1.0), max(rgb.r, max(rgb.g, rgb.b))));
}`;

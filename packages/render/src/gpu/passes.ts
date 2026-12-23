/** The compositor's own shaders. All buffers hold premultiplied, display-encoded colour. */
import { BLEND_FUNCTIONS } from "./blend.glsl.ts";
import { COLOR } from "./glsl.ts";

/** A layer buffer, whose first pixel is at `uAt` of the frame, over a backdrop with a blend mode. */
export const BLEND = `
uniform sampler2D uTex;
uniform sampler2D uBackdrop;
uniform int uMode;
uniform float uOpacity;
uniform ivec2 uAt;
out vec4 o;
${COLOR}
${BLEND_FUNCTIONS}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 b = texelFetch(uBackdrop, p, 0);
  vec4 s = texelFetch(uTex, p - uAt, 0) * uOpacity;
  o = composite(uMode, b, s);
}`;

/** An adjustment layer: the processed backdrop replaces the original where the layer covers. */
export const ADJUSTMENT = `
uniform sampler2D uTex;
uniform sampler2D uBackdrop;
uniform sampler2D uCover;
uniform int uMode;
uniform float uOpacity;
out vec4 o;
${COLOR}
${BLEND_FUNCTIONS}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 b = texelFetch(uBackdrop, p, 0);
  vec4 s = texelFetch(uTex, p, 0);
  vec4 result = uMode == 0 ? s : composite(uMode, b, s);
  o = mix(b, result, texelFetch(uCover, p, 0).r * uOpacity);
}`;

export const MATTE = `
uniform sampler2D uTex;
uniform sampler2D uMatte;
uniform int uMode;
uniform float uOpacity;
out vec4 o;
${COLOR}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 m = texelFetch(uMatte, p, 0) * uOpacity;
  // Luma of the premultiplied colour: a transparent matte pixel counts as black.
  float k = clamp(uMode < 2 ? m.a : luma(m.rgb), 0.0, 1.0);
  if (uMode == 1 || uMode == 3) k = 1.0 - k;
  o = texelFetch(uTex, p, 0) * k;
}`;

/** Joins one mask's coverage to those before it. */
export const COMBINE = `
uniform sampler2D uTex;
uniform sampler2D uNext;
uniform int uMode;
uniform int uInverted;
uniform float uOpacity;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float a = texelFetch(uTex, p, 0).r;
  float c = clamp(texelFetch(uNext, p, 0).a, 0.0, 1.0);
  if (uInverted == 1) c = 1.0 - c;
  c *= uOpacity;
  o = vec4(uMode == 0 ? a + c - a * c : uMode == 1 ? a * (1.0 - c) : a * c);
}`;

export const COVER = `
uniform sampler2D uTex;
uniform sampler2D uCover;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  o = texelFetch(uTex, p, 0) * texelFetch(uCover, p, 0).r;
}`;

/** One motion blur sample, added as light. */
export const ACCUMULATE = `
uniform sampler2D uTex;
uniform float uWeight;
out vec4 o;
${COLOR}
void main() {
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0);
  o = vec4(toLinear(straight(c)) * c.a, c.a) * uWeight;
}`;

/**
 * One sample composited over what lies below, then added as light: the open shutter sees the whole
 * picture, so a moving edge mixes with its background the way it would in a camera.
 */
export const ACCUMULATE_OVER = `
uniform sampler2D uTex;
uniform sampler2D uBackdrop;
uniform int uMode;
uniform float uOpacity;
uniform float uWeight;
uniform ivec2 uAt;
out vec4 o;
${COLOR}
${BLEND_FUNCTIONS}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 b = texelFetch(uBackdrop, p + uAt, 0);
  vec4 c = composite(uMode, b, texelFetch(uTex, p, 0) * uOpacity);
  o = vec4(toLinear(straight(c)) * c.a, c.a) * uWeight;
}`;

export const RESOLVE = `
uniform sampler2D uTex;
uniform ivec2 uAt;
out vec4 o;
${COLOR}
void main() {
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.xy) - uAt, 0);
  float a = clamp(c.a, 0.0, 1.0);
  o = c.a > 1e-5 ? vec4(toDisplay(c.rgb / c.a) * a, a) : vec4(0.0);
}`;

/**
 * To 8 bits with a fixed noise that leaves exact values exact and breaks gradient bands. The canvas
 * has its first row at the bottom, hence the flip.
 */
export const PRESENT = `
uniform sampler2D uTex;
uniform vec2 uSize;
uniform int uOpaque;
uniform int uDither;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec4 c = clamp(texelFetch(uTex, p, 0), 0.0, 1.0);
  c.rgb = min(c.rgb, vec3(uOpaque == 1 ? 1.0 : c.a));
  if (uOpaque == 1) c.a = 1.0;
  float n = fract(52.9829189 * fract(dot(vec2(p), vec2(0.06711056, 0.00583715))));
  o = uDither == 1 ? floor(c * 255.0 + 0.07 + 0.86 * n) / 255.0 : c;
}`;

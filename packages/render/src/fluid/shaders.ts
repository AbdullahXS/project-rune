/**
 * The solver and the look. The state is one float texture, one cell larger than the grid each way:
 * red is the speed through the left side of a cell, green through its top (cells per second), blue
 * the density, alpha the heat. Positions are in cells.
 */
import { NOISE } from "../gpu/glsl.ts";

export const DT = "(1.0 / 60.0)";

const SAMPLE = `
uniform vec2 uCells;
uniform int uWalls;
vec4 cellAt(sampler2D t, ivec2 p, ivec2 last) { return texelFetch(t, clamp(p, ivec2(0), last), 0); }
float bilinear(sampler2D t, vec2 q, ivec2 last, int c) {
  ivec2 i = ivec2(floor(q));
  vec2 f = q - floor(q);
  return mix(
    mix(cellAt(t, i, last)[c], cellAt(t, i + ivec2(1, 0), last)[c], f.x),
    mix(cellAt(t, i + ivec2(0, 1), last)[c], cellAt(t, i + ivec2(1, 1), last)[c], f.x), f.y);
}
float uAt(sampler2D t, vec2 x) {
  return bilinear(t, x - vec2(0.0, 0.5), ivec2(uCells) - ivec2(0, 1), 0);
}
float vAt(sampler2D t, vec2 x) {
  return bilinear(t, x - vec2(0.5, 0.0), ivec2(uCells) - ivec2(1, 0), 1);
}
vec2 velocityAt(sampler2D t, vec2 x) { return vec2(uAt(t, x), vAt(t, x)); }
bool outside(vec2 x) { return any(lessThan(x, vec2(0.0))) || any(greaterThan(x, uCells)); }
vec2 scalarsAt(sampler2D t, vec2 x) {
  if (uWalls == 0 && outside(x)) return vec2(0.0);
  ivec2 last = ivec2(uCells) - 1;
  return vec2(bilinear(t, x - 0.5, last, 2), bilinear(t, x - 0.5, last, 3));
}
/* Where what is at \`x\` was one step ago (\`way\` -1), or will be (1). */
vec2 trace(sampler2D flow, vec2 x, vec2 wind, float way) {
  vec2 middle = x + way * 0.5 * ${DT} * (velocityAt(flow, x) + wind);
  vec2 there = x + way * ${DT} * (velocityAt(flow, middle) + wind);
  return uWalls == 1 ? clamp(there, vec2(0.0), uCells) : there;
}
`;

export const ADVECT = `
uniform sampler2D uState;
uniform vec2 uWind;
out vec4 o;
${SAMPLE}
void main() {
  vec2 p = floor(gl_FragCoord.xy);
  o = vec4(
    uAt(uState, trace(uState, p + vec2(0.0, 0.5), uWind, -1.0)),
    vAt(uState, trace(uState, p + vec2(0.5, 0.0), uWind, -1.0)),
    scalarsAt(uState, trace(uState, p + 0.5, uWind, -1.0)));
}`;

/** The second half of MacCormack: the error of going there and back is taken off again. */
export const CORRECT = `
uniform sampler2D uState;
uniform sampler2D uForward;
uniform vec2 uWind;
out vec4 o;
${SAMPLE}
vec2 around(vec2 q, ivec2 last, int c) {
  ivec2 i = ivec2(floor(q));
  float a = cellAt(uState, i, last)[c], b = cellAt(uState, i + ivec2(1, 0), last)[c];
  float d = cellAt(uState, i + ivec2(0, 1), last)[c], e = cellAt(uState, i + ivec2(1, 1), last)[c];
  return vec2(min(min(a, b), min(d, e)), max(max(a, b), max(d, e)));
}
float corrected(vec2 x, vec2 offset, ivec2 last, int c) {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float forward = texelFetch(uForward, p, 0)[c];
  vec2 from = trace(uState, x, uWind, -1.0);
  vec2 to = trace(uState, x, uWind, 1.0);
  if (outside(from) || outside(to)) return forward;
  float back = bilinear(uForward, to - offset, last, c);
  vec2 limits = around(from - offset, last, c);
  // Sharpening what is carried along adds a little of it, so it gets less than the speed does.
  float better = forward + (c < 2 ? 0.5 : 0.35) * (texelFetch(uState, p, 0)[c] - back);
  return better < limits.x || better > limits.y ? forward : better;
}
void main() {
  vec2 p = floor(gl_FragCoord.xy);
  ivec2 cells = ivec2(uCells);
  o = vec4(
    corrected(p + vec2(0.0, 0.5), vec2(0.0, 0.5), cells - ivec2(0, 1), 0),
    corrected(p + vec2(0.5, 0.0), vec2(0.5, 0.0), cells - ivec2(1, 0), 1),
    corrected(p + 0.5, vec2(0.5), cells - 1, 2),
    corrected(p + 0.5, vec2(0.5), cells - 1, 3));
}`;

/** One place that gives off smoke. Its amount changes over it and in time, or it would be flat. */
export const SOURCE = `
uniform sampler2D uState;
uniform sampler2D uShape;
uniform vec2 uCells;
uniform float uCell;
uniform vec2 uLayer;
uniform int uFromLayer;
uniform vec2 uPosition;
uniform vec2 uRadius;
uniform vec2 uGive;
uniform vec2 uPush;
uniform vec2 uWind;
uniform float uGrain;
uniform vec3 uSeed;
uniform float uTime;
out vec4 o;
${NOISE}
float shapeAt(vec2 x) {
  vec2 p = x * uCell;
  vec2 uv = p / uLayer;
  vec2 d = (p - 0.5 * uLayer - uPosition) / max(uRadius, vec2(uCell * 0.5));
  float inside = all(equal(uv, clamp(uv, 0.0, 1.0))) ? 1.0 : 0.0;
  return uFromLayer == 1
    ? inside * clamp(textureLod(uShape, uv, 0.0).a, 0.0, 1.0)
    : 1.0 - smoothstep(0.45, 1.15, length(d));
}
/*
 * What the flow picked up on its way through the place during this step. Looking only where it is
 * now would leave stripes, one step apart, wherever it moves fast.
 */
float emission(vec2 x, vec2 way) {
  float shape = 0.0;
  for (int i = 0; i < 8; i++) shape += shapeAt(x - way * (float(i) + 0.5) / 8.0);
  if (shape <= 0.0) return 0.0;
  vec3 at = vec3(((x - 0.5 * way) * uCell) / uGrain, uTime * 2.6) + uSeed;
  float n = noise(at) + 0.5 * noise(at * 2.1 + 19.7);
  return shape / 8.0 * max(0.0, 1.0 + 1.6 * n);
}
void main() {
  vec2 p = floor(gl_FragCoord.xy);
  ivec2 i = ivec2(p);
  vec4 s = texelFetch(uState, i, 0);
  if (all(lessThan(p, uCells))) {
    vec2 speed = 0.5 * vec2(s.r + texelFetch(uState, i + ivec2(1, 0), 0).r,
                            s.g + texelFetch(uState, i + ivec2(0, 1), 0).g);
    vec2 way = (speed + uWind) * ${DT};
    // Filling up towards 1 and never past it, so heat and lift cannot pile up in one spot.
    vec2 share = 1.0 - exp(-uGive * emission(p + 0.5, way) * ${DT});
    s.ba += max(1.0 - s.ba, 0.0) * share;
  }
  if (uPush != vec2(0.0)) {
    s.r = mix(s.r, uPush.x, 0.25 * shapeAt(p + vec2(0.0, 0.5)));
    s.g = mix(s.g, uPush.y, 0.25 * shapeAt(p + vec2(0.5, 0.0)));
  }
  o = s;
}`;

/** A field whose curl stirs the flow without pushing it together anywhere. */
export const POTENTIAL = `
uniform float uCell;
uniform float uGrain;
uniform vec3 uSeed;
uniform float uTime;
out vec4 o;
${NOISE}
void main() {
  vec2 x = floor(gl_FragCoord.xy) * uCell / uGrain;
  float n = noise(vec3(x, uTime * 0.7) + uSeed)
    + 0.45 * noise(vec3(x * 2.3, uTime * 1.4) + uSeed.zxy);
  o = vec4(n, 0.0, 0.0, 1.0);
}`;

export const CURL = `
uniform sampler2D uState;
uniform vec2 uCells;
out vec4 o;
vec2 centre(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(uCells) - 1);
  vec4 s = texelFetch(uState, p, 0);
  return 0.5 * vec2(s.r + texelFetch(uState, p + ivec2(1, 0), 0).r,
                    s.g + texelFetch(uState, p + ivec2(0, 1), 0).g);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float w = 0.5 * (centre(p + ivec2(1, 0)).y - centre(p - ivec2(1, 0)).y)
          - 0.5 * (centre(p + ivec2(0, 1)).x - centre(p - ivec2(0, 1)).x);
  o = vec4(w, 0.0, 0.0, 1.0);
}`;

export const FORCES = `
uniform sampler2D uState;
uniform sampler2D uCurl;
uniform sampler2D uPotential;
uniform vec2 uCells;
uniform int uWalls;
uniform float uLift;
uniform float uSwirl;
uniform float uStir;
uniform vec3 uKeep;
out vec4 o;
float curlAt(ivec2 p) { return texelFetch(uCurl, clamp(p, ivec2(0), ivec2(uCells) - 1), 0).r; }
/* Vorticity confinement: pushes around each whirl the way it already turns. */
vec2 confine(ivec2 p) {
  vec2 n = 0.5 * vec2(abs(curlAt(p + ivec2(1, 0))) - abs(curlAt(p - ivec2(1, 0))),
                      abs(curlAt(p + ivec2(0, 1))) - abs(curlAt(p - ivec2(0, 1))));
  n /= length(n) + 1e-4;
  return uSwirl * curlAt(p) * vec2(n.y, -n.x);
}
vec4 state(ivec2 p) { return texelFetch(uState, clamp(p, ivec2(0), ivec2(uCells) - 1), 0); }
float psi(ivec2 p) { return texelFetch(uPotential, p, 0).r; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 cells = ivec2(uCells);
  vec4 s = texelFetch(uState, p, 0);
  vec2 force = vec2(0.0);
  if (uSwirl > 0.0) {
    force = 0.5 * vec2(confine(p).x + confine(p - ivec2(1, 0)).x,
                       confine(p).y + confine(p - ivec2(0, 1)).y);
  }
  if (uStir > 0.0 && all(lessThan(p, cells))) {
    vec2 here = state(p).ba;
    // Mostly where there is something to stir.
    float weight = 0.2 + 0.8 * clamp(here.x + here.y, 0.0, 1.0);
    force += uStir * weight
      * vec2(psi(p + ivec2(0, 1)) - psi(p), psi(p) - psi(p + ivec2(1, 0)));
  }
  force.y -= uLift * 0.5 * (state(p).a + state(p - ivec2(0, 1)).a);
  s.rg = (s.rg + force * ${DT}) * uKeep.x;
  s.rg = clamp(s.rg, vec2(-600.0), vec2(600.0));
  s.ba = max(s.ba, 0.0) * uKeep.yz;
  if (p.x >= cells.x) s.gba = vec3(0.0);
  if (p.y >= cells.y) s.rba = vec3(0.0);
  if (uWalls == 1) {
    if (p.x == 0 || p.x >= cells.x) s.r = 0.0;
    if (p.y == 0 || p.y >= cells.y) s.g = 0.0;
  }
  o = s;
}`;

export const DIVERGENCE = `
uniform sampler2D uState;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uState, p, 0);
  o = vec4(texelFetch(uState, p + ivec2(1, 0), 0).r - s.r
         + texelFetch(uState, p + ivec2(0, 1), 0).g - s.g, 0.0, 0.0, 1.0);
}`;

/*
 * A wall has no neighbour behind it. An open edge has pressure 0 just beyond the finest grid;
 * `uEdge` (left, top, right, bottom) says how far that is on this grid, or the solver would not
 * settle.
 */
const PRESSURE = `
uniform sampler2D uP;
uniform sampler2D uRhs;
uniform vec2 uCells;
uniform vec4 uEdge;
vec2 neighbours(ivec2 p) {
  float sum = 0.0, count = 0.0;
  ivec2 cells = ivec2(uCells);
  if (p.x > 0) { sum += texelFetch(uP, p - ivec2(1, 0), 0).r; count++; } else count += uEdge.x;
  if (p.y > 0) { sum += texelFetch(uP, p - ivec2(0, 1), 0).r; count++; } else count += uEdge.y;
  if (p.x < cells.x - 1) { sum += texelFetch(uP, p + ivec2(1, 0), 0).r; count++; }
  else count += uEdge.z;
  if (p.y < cells.y - 1) { sum += texelFetch(uP, p + ivec2(0, 1), 0).r; count++; }
  else count += uEdge.w;
  return vec2(sum, count);
}
`;

/** Red-black Gauss-Seidel: the cells of one colour of a chess board are solved. */
export const SMOOTH = `
uniform int uColour;
out vec4 o;
${PRESSURE}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float value = texelFetch(uP, p, 0).r;
  if (((p.x + p.y) & 1) == uColour) {
    vec2 n = neighbours(p);
    value = (n.x - texelFetch(uRhs, p, 0).r) / max(n.y, 1.0);
  }
  o = vec4(value, 0.0, 0.0, 1.0);
}`;

/** What is left unsolved, summed over the four cells a coarse one stands for. */
export const RESTRICT = `
out vec4 o;
${PRESSURE}
float left(ivec2 p) {
  if (any(greaterThanEqual(p, ivec2(uCells)))) return 0.0;
  vec2 n = neighbours(p);
  return texelFetch(uRhs, p, 0).r - (n.x - n.y * texelFetch(uP, p, 0).r);
}
void main() {
  ivec2 p = 2 * ivec2(gl_FragCoord.xy);
  o = vec4(left(p) + left(p + ivec2(1, 0)) + left(p + ivec2(0, 1)) + left(p + ivec2(1, 1)),
           0.0, 0.0, 1.0);
}`;

export const PROLONG = `
uniform sampler2D uP;
uniform sampler2D uCoarse;
uniform int uWalls;
uniform vec4 uEdge;
out vec4 o;
float coarse(ivec2 p) {
  ivec2 size = textureSize(uCoarse, 0);
  float value = texelFetch(uCoarse, clamp(p, ivec2(0), size - 1), 0).r;
  if (uWalls == 1) return value;
  // Carried on in a straight line through the place where the pressure is 0.
  if (p.x < 0) value *= 1.0 - uEdge.x;
  if (p.y < 0) value *= 1.0 - uEdge.y;
  if (p.x >= size.x) value *= 1.0 - uEdge.z;
  if (p.y >= size.y) value *= 1.0 - uEdge.w;
  return value;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 q = gl_FragCoord.xy * 0.5 - 0.5;
  ivec2 i = ivec2(floor(q));
  vec2 f = q - floor(q);
  float e = mix(mix(coarse(i), coarse(i + ivec2(1, 0)), f.x),
                mix(coarse(i + ivec2(0, 1)), coarse(i + ivec2(1, 1)), f.x), f.y);
  o = vec4(texelFetch(uP, p, 0).r + e, 0.0, 0.0, 1.0);
}`;

export const GRADIENT = `
uniform sampler2D uState;
uniform sampler2D uP;
uniform vec2 uCells;
uniform int uWalls;
out vec4 o;
float pressure(ivec2 p) {
  if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, ivec2(uCells)))) return 0.0;
  return texelFetch(uP, p, 0).r;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 cells = ivec2(uCells);
  vec4 s = texelFetch(uState, p, 0);
  if (p.y < cells.y) s.r -= pressure(p) - pressure(p - ivec2(1, 0));
  if (p.x < cells.x) s.g -= pressure(p) - pressure(p - ivec2(0, 1));
  if (uWalls == 1) {
    if (p.x == 0 || p.x >= cells.x) s.r = 0.0;
    if (p.y == 0 || p.y >= cells.y) s.g = 0.0;
  }
  o = s;
}`;

/** For drawing: density, heat and the speed at the middle of each cell. */
export const PRESENT_STATE = `
uniform sampler2D uState;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uState, p, 0);
  o = vec4(s.b, s.a,
           0.5 * (s.r + texelFetch(uState, p + ivec2(1, 0), 0).r),
           0.5 * (s.g + texelFetch(uState, p + ivec2(0, 1), 0).g));
}`;

/**
 * The light, once per cell: how much gets through to here (r), how far this is the side that faces
 * the light (g), and the heat nearby that glows into the air around (b).
 */
export const LIGHT = `
uniform sampler2D uPresent;
uniform vec2 uCells;
uniform vec2 uToward;
uniform float uCover;
out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy;
  float longer = max(uCells.x, uCells.y);
  float stride = longer * 0.3 / 32.0;
  float thick = 0.0;
  // Each cell starts a little differently, so the steps do not show as bands.
  float jitter = fract(52.9829189 * fract(dot(floor(p), vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 32; i++) {
    vec2 q = p + uToward * stride * (float(i) + 0.3 + 0.7 * jitter);
    if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, uCells))) break;
    thick += texture(uPresent, q / uCells).r;
  }
  float through = exp(-uCover * thick * stride / longer * 9.0);
  float near = 0.0, far = 0.0;
  for (int i = 1; i <= 3; i++) {
    float d = longer * 0.008 * float(i);
    near += texture(uPresent, (p - uToward * d) / uCells).r;
    far += texture(uPresent, (p + uToward * d) / uCells).r;
  }
  float facing = clamp((near - far) / (near + far + 0.15), -1.0, 1.0);
  float warm = 0.0;
  for (int i = 0; i < 24; i++) {
    float a = 2.39996 * float(i);
    float r = sqrt((float(i) + 0.5) / 24.0) * longer * 0.07;
    warm += texture(uPresent, (p + r * vec2(cos(a), sin(a))) / uCells).g;
  }
  o = vec4(through, facing, warm / 24.0, 1.0);
}`;

/** The picture: premultiplied, display-encoded. */
export const DRAW = `
uniform sampler2D uPresent;
uniform sampler2D uLit;
uniform vec2 uCells;
uniform float uCell;
uniform vec2 uLayer;
uniform vec2 uWind;
uniform float uAhead;
uniform vec4 uColours[16];
uniform float uStops[16];
uniform int uCount;
uniform int uByHeat;
uniform float uCover;
uniform float uGlow;
uniform float uLight;
uniform vec3 uTint;
uniform float uFeather;
in vec2 vLocal;
out vec4 o;

/* Cubic B-spline in four bilinear reads: no cell edges show, however far it is scaled up. */
vec4 smoothly(sampler2D t, vec2 x) {
  vec2 q = x - 0.5;
  vec2 f = fract(q);
  q -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = 1.0 - g0;
  vec2 h0 = (q - 0.5 + w1 / g0) / uCells;
  vec2 h1 = (q + 1.5 + w3 / g1) / uCells;
  return g0.y * (g0.x * texture(t, h0) + g1.x * texture(t, vec2(h1.x, h0.y)))
       + g1.y * (g0.x * texture(t, vec2(h0.x, h1.y)) + g1.x * texture(t, h1));
}
vec4 ramp(float t) {
  vec4 colour = uColours[0];
  for (int i = 1; i < uCount; i++) {
    float k = clamp((t - uStops[i - 1]) / max(uStops[i] - uStops[i - 1], 1e-5), 0.0, 1.0);
    colour = mix(colour, uColours[i], k);
  }
  return colour;
}
void main() {
  vec2 local = vLocal + 0.5 * uLayer;
  vec2 x = local / uCell;
  // The share of the next step already gone, so 24 and 25 frames a second play evenly.
  x -= (texture(uPresent, x / uCells).ba + uWind) * uAhead;
  vec2 here = max(smoothly(uPresent, x).rg, 0.0);
  vec3 lit = texture(uLit, x / uCells).rgb;
  float cover = 1.0 - exp(-uCover * here.x);
  vec4 body = ramp(clamp(uByHeat == 1 ? here.y : here.x, 0.0, 1.0));
  vec3 colour = body.rgb;
  if (uLight > 0.0) {
    float sun = lit.x * (1.0 + 0.6 * lit.y);
    // Light from the air around fills the shadows; thick parts get less of it.
    float air = 0.55 - 0.2 * cover;
    colour *= mix(vec3(1.0), vec3(air) + uTint * sun * 0.95, uLight);
  }
  float alpha = cover * body.a;
  vec3 rgb = colour * alpha;
  if (uGlow > 0.0) {
    float heat = here.y;
    vec4 flame = ramp(clamp(heat, 0.0, 1.0));
    rgb += uGlow * flame.rgb * flame.a * smoothstep(0.03, 0.8, heat) * min(heat, 2.0);
    rgb += uGlow * 0.1 * ramp(0.55).rgb * lit.z;
  }
  vec2 edge = min(local, uLayer - local);
  float inside = smoothstep(0.0, uFeather, edge.x) * smoothstep(0.0, uFeather, edge.y);
  o = vec4(rgb, alpha) * inside;
  // A trace of grain keeps soft slopes from banding in 8 bits.
  float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  o = max(o + (grain - 0.5) / 255.0 * step(0.002, o.a + o.r + o.g + o.b), 0.0);
  o.a = min(o.a, 1.0);
}`;

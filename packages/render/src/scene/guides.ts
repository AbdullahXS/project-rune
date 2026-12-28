/**
 * What helps while a scene is worked on and is never part of a picture: a measured floor that ends
 * at the horizon, and an outline around picked objects. Laid over the finished scene picture.
 */
import { type FrameCamera, SENSOR_WIDTH } from "@rune/motion";
import { Color, DoubleSide, type Material, MeshBasicMaterial, type Texture } from "three";
import type { Gpu, Target } from "../gpu/gpu.ts";
import type { Drawn } from "./objects.ts";

type Rgb = readonly [number, number, number];

export interface SceneGuides {
  /** The measured plane: across which axis (0 x, 1 y, 2 z) and where along it. */
  grid?: {
    axis: 0 | 1 | 2;
    at: number;
    /** Colour of the lines. */
    color: Rgb;
    /** Colours of the x, y and z axes. */
    axes: readonly [Rgb, Rgb, Rgb];
    /** Always behind the objects: for a view straight at the plane. */
    behind?: boolean;
  };
  outline?: {
    objects: readonly string[];
    color: Rgb;
    /** Pixels of the picture. */
    width: number;
  };
}

/** Rays of the picture: the point `uEye + t * ray` is `t` away in depth. First row at the top. */
const GRID = `
uniform highp sampler2D uDepth;
uniform vec2 uRange;
uniform vec2 uSize;
uniform vec3 uEye, uRight, uUp, uAhead;
uniform int uAxis;
uniform float uAt;
uniform bool uBehind;
uniform vec3 uColor, uFirst, uSecond;
out vec4 o;

vec3 order(vec3 v) { return uAxis == 1 ? v.xzy : uAxis == 0 ? v.zyx : v; }
/* How much of a line of one pixel at every multiple of the step covers this pixel. */
float lines(vec2 at, vec2 width, float step) {
  vec2 d = abs(fract(at / step - 0.5) - 0.5) * step / width;
  return 1.0 - min(min(d.x, d.y), 1.0);
}
void main() {
  vec2 p = gl_FragCoord.xy / uSize * 2.0 - 1.0;
  vec3 ray = order(uAhead + uRight * p.x - uUp * p.y);
  vec3 eye = order(uEye);
  float t = (uAt - eye.z) / ray.z;
  vec2 at = eye.xy + ray.xy * t;
  /* Exact widths of a pixel on the plane; differences of the pixels around break at the horizon. */
  vec3 dx = order(uRight) * 2.0 / uSize.x, dy = order(uUp) * 2.0 / uSize.y;
  vec2 gx = t * (dx.xy - ray.xy * dx.z / ray.z), gy = t * (dy.xy - ray.xy * dy.z / ray.z);
  vec2 width = max(sqrt(gx * gx + gy * gy), 1e-9);
  o = vec4(0.0);
  if (t <= 0.0) return;
  float z = texelFetch(uDepth, ivec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y), 0).r;
  if (z < 1.0) {
    float n = z * 2.0 - 1.0;
    float depth = 2.0 * uRange.x * uRange.y / (uRange.y + uRange.x - n * (uRange.y - uRange.x));
    if (uBehind || depth < t * 0.9995) return;
  }
  /* Steps of ten, chosen by how dense they would look, one fading into the next. */
  float dense = max(width.x, width.y) * 9.0;
  float level = log(dense) / log(10.0);
  float fine = pow(10.0, ceil(level)), fade = ceil(level) - level;
  float seen = max(lines(at, width, fine) * fade * 0.4,
    max(lines(at, width, fine * 10.0) * mix(0.4, 0.75, fade), lines(at, width, fine * 100.0) * 0.75));
  /* Flat against the eye it would only shimmer. */
  float lean = abs(ray.z) / length(ray);
  seen *= smoothstep(0.004, 0.09, lean);
  vec3 color = uColor;
  vec2 own = 1.0 - min(abs(at) / (width * 1.25), 1.0);
  float axis = max(own.x, own.y) * smoothstep(0.002, 0.03, lean);
  if (axis > 0.0) color = mix(color, own.y >= own.x ? uFirst : uSecond, min(axis * 2.0, 1.0));
  seen = max(seen * 0.55, axis * 0.9);
  o = vec4(color * seen, seen);
}`;

/** The line where floor and sky meet. */
const HORIZON = `
uniform vec2 uSize;
uniform vec3 uRight, uUp, uAhead, uColor;
out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy / uSize * 2.0 - 1.0;
  float fall = uAhead.y + uRight.y * p.x - uUp.y * p.y;
  float pixel = length(vec2(uRight.y / uSize.x, uUp.y / uSize.y)) * 2.0;
  float seen = (1.0 - min(abs(fall) / max(pixel, 1e-9), 1.0)) * 0.35;
  o = vec4(uColor * seen, seen);
}`;

/** Around what the mask covers, not over it. */
const OUTLINE = `
uniform sampler2D uMask;
uniform vec2 uSize;
uniform vec3 uColor;
uniform float uWidth;
out vec4 o;
void main() {
  vec2 at = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  float inside = texture(uMask, at / uSize).r;
  float near = 0.0;
  for (int i = 0; i < 24; i++) {
    float a = float(i) * 0.2617994;
    float r = i % 2 == 0 ? uWidth : uWidth * 0.55;
    near = max(near, texture(uMask, (at + vec2(cos(a), sin(a)) * r) / uSize).r);
  }
  float seen = near * (1.0 - inside);
  o = vec4(uColor * seen, seen);
}`;

const FLAT = new MeshBasicMaterial({ color: new Color(1, 1, 1), side: DoubleSide });

export function drawGrid(
  gpu: Gpu,
  grid: NonNullable<SceneGuides["grid"]>,
  camera: FrameCamera,
  depth: Texture,
  range: { near: number; far: number },
  out: Target,
) {
  const m = camera.matrix;
  const across = SENSOR_WIDTH / 2 / camera.lens;
  const down = (across * out.height) / out.width;
  const axis = (i: number, k: number) => [0, 1, 2].map((r) => (m[i * 4 + r] as number) * k);
  const rays = { uRight: axis(0, across), uUp: axis(1, down), uAhead: axis(2, -1) };
  // The plane's own two axes, in the order the shader puts them.
  const [first, second] = ([
    [2, 1],
    [0, 2],
    [0, 1],
  ][grid.axis] ?? [0, 2]) as [number, number];
  gpu.pass(
    GRID,
    {
      ...rays,
      uDepth: depth,
      uRange: [range.near, range.far],
      uEye: [m[12], m[13], m[14]] as number[],
      uAxis: grid.axis,
      uAt: grid.at,
      uBehind: grid.behind ? 1 : 0,
      uColor: [...grid.color],
      uFirst: [...(grid.axes[first] as Rgb)],
      uSecond: [...(grid.axes[second] as Rgb)],
    },
    out,
    { blend: "over" },
  );
  if (grid.axis !== 1) return;
  gpu.pass(HORIZON, { ...rays, uColor: [...grid.color] }, out, { blend: "over" });
}

/** `render` draws the scene with the camera as it stands into the bound buffer. */
export function drawOutline(
  gpu: Gpu,
  outline: NonNullable<SceneGuides["outline"]>,
  drawn: readonly Drawn[],
  mask: Target,
  render: () => void,
  out: Target,
) {
  const wanted = new Set(outline.objects);
  const before = drawn.map(({ mesh }) => mesh.material as Material | Material[]);
  let any = false;
  drawn.forEach(({ solid, mesh, looks }) => {
    mesh.visible = wanted.has(solid);
    any ||= mesh.visible;
    // Geometry in groups is only drawn where a material covers it.
    mesh.material = looks.length === 1 ? FLAT : looks.map(() => FLAT);
  });
  if (any) {
    gpu.clear(mask);
    gpu.three.setRenderTarget(mask.target);
    render();
    const look = { uMask: mask.texture, uColor: [...outline.color], uWidth: outline.width };
    gpu.pass(OUTLINE, look, out, { blend: "over" });
  }
  drawn.forEach(({ mesh }, i) => {
    mesh.material = before[i] as Material | Material[];
    mesh.visible = true;
  });
}

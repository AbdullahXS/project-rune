/**
 * HDR footage (PQ and HLG, as phones and cameras record it) brought to the brightness everything
 * else has. Browsers do this each in their own way, and some not at all: then it looks grey and
 * dull. So the raw picture is converted here, by one rule on every device.
 *
 * White as recommended for HDR (203 nits, ITU-R BT.2408) becomes nearly white; what is brighter
 * fades towards white instead of being cut off.
 */
import { VideoSample } from "mediabunny";
import { createCanvas } from "../canvas.ts";

export type Hdr = "PQ" | "HLG";

export function hdrKind(space: VideoColorSpaceInit): Hdr | null {
  const transfer = space.transfer as string | null | undefined;
  return transfer === "pq" ? "PQ" : transfer === "hlg" ? "HLG" : null;
}

const WHITE = 203;
/** Up to here brightness stays as it is, as a share of white. */
const KNEE = 0.6;

const pq = (e: number) => {
  const p = Math.max(0, e) ** (1 / 78.84375);
  return (
    10_000 * (Math.max(0, p - 0.8359375) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125)
  );
};
const hlg = (e: number) =>
  e <= 0.5 ? (e * e) / 3 : (Math.exp((e - 0.55991073) / 0.17883277) + 0.28466892) / 12;
const shoulder = (x: number) =>
  x <= KNEE ? x : KNEE + (1 - KNEE) * (1 - Math.exp(-(x - KNEE) / (1 - KNEE)));
const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

/** What a grey of this signal becomes, 0 to 1. The shader below does the same with colours. */
export function normalGrey(signal: number, kind: Hdr): number {
  const nits = kind === "PQ" ? pq(signal) : 1000 * hlg(signal) ** 1.2;
  return encode(shoulder(nits / WHITE));
}

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uY;
uniform usampler2D uU;
uniform usampler2D uV;
uniform bool uPaired;
uniform bool uHlg;
uniform bool uWide;
uniform float uHeight;
/** Luma: offset and range; chroma: middle and range. In steps of the file. */
uniform vec4 uRange;
/** Chroma samples per picture pixel. */
uniform vec2 uSub;
/** Red and blue from their differences. */
uniform vec2 uBack;
uniform vec2 uWeights;
out vec4 o;

vec2 chromaAt(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(uU, 0) - 1);
  uvec4 first = texelFetch(uU, p, 0);
  return vec2(first.r, uPaired ? first.g : texelFetch(uV, p, 0).r);
}
vec3 fromPq(vec3 e) {
  vec3 p = pow(max(e, 0.0), vec3(1.0 / 78.84375));
  return 10000.0 * pow(max(p - 0.8359375, 0.0) / (18.8515625 - 18.6875 * p), vec3(1.0 / 0.1593017578125));
}
vec3 fromHlg(vec3 e) {
  e = max(e, 0.0);
  return mix(e * e / 3.0, (exp((e - 0.55991073) / 0.17883277) + 0.28466892) / 12.0, greaterThan(e, vec3(0.5)));
}
vec3 encode(vec3 x) {
  return mix(12.92 * x, 1.055 * pow(max(x, 0.0), vec3(1.0 / 2.4)) - 0.055, greaterThan(x, vec3(0.0031308)));
}
void main() {
  vec2 at = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);
  float y = (float(texelFetch(uY, ivec2(at), 0).r) - uRange.x) / uRange.y;
  // Chroma lies level with the left one of two pixels, and between two rows.
  vec2 c = vec2((at.x - 0.5) * uSub.x, uSub.y < 1.0 ? at.y * uSub.y - 0.5 : at.y - 0.5);
  ivec2 base = ivec2(floor(c));
  vec2 f = c - vec2(base);
  vec2 uv = mix(
    mix(chromaAt(base), chromaAt(base + ivec2(1, 0)), f.x),
    mix(chromaAt(base + ivec2(0, 1)), chromaAt(base + ivec2(1, 1)), f.x),
    f.y
  );
  uv = (uv - uRange.z) / uRange.w;
  float r = y + uBack.x * uv.y;
  float b = y + uBack.y * uv.x;
  float g = (y - uWeights.x * r - uWeights.y * b) / (1.0 - uWeights.x - uWeights.y);
  vec3 light = vec3(r, g, b);
  if (uHlg) {
    light = fromHlg(light);
    light *= 1000.0 * pow(max(dot(light, vec3(0.2627, 0.678, 0.0593)), 1e-6), 0.2);
  } else light = fromPq(light);
  light /= ${WHITE.toFixed(1)};
  if (uWide) {
    light = mat3(
      1.660491, -0.124550, -0.018151,
      -0.587641, 1.132900, -0.100579,
      -0.072850, -0.008349, 1.118730
    ) * light;
  }
  light = max(light, 0.0);
  float most = max(light.r, max(light.g, light.b));
  // All three together, so that a bright colour keeps its hue.
  if (most > ${KNEE.toFixed(2)}) {
    float k = ${KNEE.toFixed(2)};
    light *= (k + (1.0 - k) * (1.0 - exp(-(most - k) / (1.0 - k)))) / most;
  }
  o = vec4(encode(light), 1.0);
}`;

/** Planes, bits and chroma samples per pixel of the raw formats this can read. */
const FORMATS: Record<string, { bits: number; sub: [number, number]; paired?: true }> = {
  NV12: { bits: 8, sub: [0.5, 0.5], paired: true },
  I420: { bits: 8, sub: [0.5, 0.5] },
  I420P10: { bits: 10, sub: [0.5, 0.5] },
  I420P12: { bits: 12, sub: [0.5, 0.5] },
  I422: { bits: 8, sub: [0.5, 1] },
  I422P10: { bits: 10, sub: [0.5, 1] },
  I422P12: { bits: 12, sub: [0.5, 1] },
  I444: { bits: 8, sub: [1, 1] },
  I444P10: { bits: 10, sub: [1, 1] },
  I444P12: { bits: 12, sub: [1, 1] },
};

interface Lab {
  canvas: OffscreenCanvas;
  gl: WebGL2RenderingContext;
  at(name: string): WebGLUniformLocation | null;
  textures: WebGLTexture[];
}
let lab: Lab | null = null;

/** One for the page or worker; made again when the graphics chip was reset. */
function openLab(): Lab | null {
  if (lab && !lab.gl.isContextLost()) return lab;
  lab = null;
  const canvas = createCanvas(1, 1);
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type) as WebGLShader;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.error(gl.getProgramInfoLog(program));
    return null;
  }
  // biome-ignore lint/correctness/useHookAtTopLevel: a call of WebGL, not of React
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const textures = [0, 1, 2].map((unit) => {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
    }
    return texture;
  });
  lab = { canvas, gl, textures, at: (name) => gl.getUniformLocation(program, name) };
  return lab;
}

/** The picture at normal brightness, or null where its raw values cannot be had. Leaves `sample` open. */
export async function toNormal(
  sample: VideoSample,
  declared: VideoColorSpaceInit,
): Promise<VideoSample | null> {
  const kind = hdrKind(declared);
  const { format } = sample;
  const spec = format ? FORMATS[format] : undefined;
  if (!kind || !spec) return null;
  const { width, height } = sample.visibleRect;
  const data = new Uint8Array(sample.allocationSize());
  const layout = await sample.copyTo(data);
  const made = openLab();
  if (!made) return null;
  const { canvas, gl, at } = made;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  gl.viewport(0, 0, width, height);
  const deep = spec.bits > 8;
  const [cw, ch] = [Math.ceil(width * spec.sub[0]), Math.ceil(height * spec.sub[1])];
  for (const [unit, plane] of layout.entries()) {
    if (unit > 2) break;
    const paired = spec.paired && unit === 1;
    const [w, h] = unit ? [cw, ch] : [width, height];
    const texel = (deep ? 2 : 1) * (paired ? 2 : 1);
    const bytes = data.subarray(plane.offset, plane.offset + plane.stride * h);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, plane.stride / texel);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      deep ? gl.R16UI : paired ? gl.RG8UI : gl.R8UI,
      w,
      h,
      0,
      paired ? gl.RG_INTEGER : gl.RED_INTEGER,
      deep ? gl.UNSIGNED_SHORT : gl.UNSIGNED_BYTE,
      deep ? new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1) : bytes,
    );
  }
  const steps = 2 ** (spec.bits - 8);
  const most = 2 ** spec.bits - 1;
  const full = declared.fullRange === true;
  const [red, blue] = declared.matrix === "bt709" ? [0.2126, 0.0722] : [0.2627, 0.0593];
  gl.uniform1i(at("uY"), 0);
  gl.uniform1i(at("uU"), 1);
  gl.uniform1i(at("uV"), 2);
  gl.uniform1i(at("uPaired"), spec.paired ? 1 : 0);
  gl.uniform1i(at("uHlg"), kind === "HLG" ? 1 : 0);
  gl.uniform1i(at("uWide"), declared.primaries === "bt709" ? 0 : 1);
  gl.uniform1f(at("uHeight"), height);
  gl.uniform4f(
    at("uRange"),
    full ? 0 : 16 * steps,
    full ? most : 219 * steps,
    128 * steps,
    full ? most : 224 * steps,
  );
  gl.uniform2f(at("uSub"), spec.sub[0], spec.sub[1]);
  gl.uniform2f(at("uBack"), 2 * (1 - red), 2 * (1 - blue));
  gl.uniform2f(at("uWeights"), red, blue);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (gl.isContextLost()) return null;
  return new VideoSample(canvas, {
    timestamp: sample.timestamp,
    duration: sample.duration,
    rotation: sample.rotation,
    flip: sample.flip,
    displayWidth: sample.squarePixelWidth,
    displayHeight: sample.squarePixelHeight,
  });
}

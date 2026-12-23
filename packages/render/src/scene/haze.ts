/**
 * Haze between the camera and what it sees, and the beams of light in it. What haze takes away is
 * worked out exactly; beams are looked up at a few points along each line of sight, different ones
 * in every render, so their average is smooth.
 */
import type { SceneFrame } from "@rune/motion";
import type { Gpu, Target, Uniforms } from "../gpu/gpu.ts";
import { floorNearness, type LensView } from "./lens.ts";
import { SHADOWS } from "./shader.ts";
import type { SharedUniforms } from "./shadows.ts";
import { lightOf, toLinear } from "./tone.ts";

/** Behind everything the haze ends here, in scene units: a sky must not depend on what moves. */
const END = 6000;

const HAZE = `
${SHADOWS}
uniform sampler2D uTex;
uniform highp sampler2D uDepth;
uniform mat4 uWorld;
/* Of the projection: scale and shift, across and up. */
uniform vec4 uLens;
uniform vec2 uRange;
uniform vec3 uFloorAt;
uniform vec3 uAir;
/* Loss for each unit, strength of beams, their pull towards the light. */
uniform vec3 uHaze;
/* Height it lies on and how fast it thins out above; 0: the same everywhere. */
uniform vec2 uLayer;
out vec4 o;
const int STEPS = 14;
const float PI = 3.14159265;

/* Haze up to height y, for one unit of way across each unit of height. */
float upTo(float y) {
  float h = y - uLayer.x;
  return h < 0.0 ? h : uLayer.y * (1.0 - exp(-h / uLayer.y));
}
float thick(float y) {
  return uLayer.y > 0.0 ? exp(-max(y - uLayer.x, 0.0) / uLayer.y) : 1.0;
}
/* Share of light that gets through t units along the ray. */
float through(vec3 eye, vec3 ray, float t) {
  float way = t;
  if (uLayer.y > 0.0) {
    float rise = ray.y * t;
    way = abs(rise) > 0.01 * uLayer.y
      ? (upTo(eye.y + rise) - upTo(eye.y)) / ray.y
      : thick(eye.y + rise * 0.5) * t;
  }
  return exp(-uHaze.x * way);
}

bool open(int tile, vec3 P) {
  int row = uTileRow + tile;
  mat4 M = mat4(sceneData(0, row), sceneData(1, row), sceneData(2, row), sceneData(3, row));
  vec4 rect = sceneData(4, row), range = sceneData(5, row);
  bool persp = rect.w > 0.5;
  vec4 c = M * vec4(P, 1.0);
  if (persp && c.w <= 0.0) return true;
  vec3 q = inTile(M, P, persp, range.x, range.y);
  if (any(lessThan(q.xy, vec2(0.0))) || any(greaterThan(q.xy, vec2(1.0)))) return true;
  float z = textureLod(uShadowAtlas, rect.xy + q.xy * rect.z, 0.0).r;
  if (z >= 1.0) return true;
  float block = persp
    ? range.x * range.y / (range.y - z * (range.y - range.x))
    : mix(range.x, range.y, z);
  return q.z < block;
}

float phase(float c) {
  float g = uHaze.z;
  return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * c, 1.5));
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 size = vec2(textureSize(uTex, 0)), uv = gl_FragCoord.xy / size;
  vec4 seen = texelFetch(uTex, p, 0);
  vec3 ray = mat3(uWorld) * vec3((uv * 2.0 - 1.0 + uLens.zw) / uLens.xy, -1.0);
  float stretch = length(ray);
  ray /= stretch;
  vec3 eye = uWorld[3].xyz;
  float z = texelFetch(uDepth, p, 0).r;
  float near = uRange.x, far = uRange.y;
  float inv = z < 1.0 ? (far + near - (z * 2.0 - 1.0) * (far - near)) / (2.0 * near * far) : 0.0;
  inv = max(inv, uFloorAt.x + dot(uFloorAt.yz, uv));
  float end = min(stretch / max(inv, 1e-6), ${END}.0);
  float left = through(eye, ray, end);

  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
  vec3 beams = vec3(0.0);
  for (int i = 0; i < uLightCount && uHaze.y > 0.0; i++) {
    vec4 a = sceneData(0, i), b = sceneData(1, i), c = sceneData(2, i);
    int kind = int(a.w), count = int(c.w);
    float shift = fract(turn + float(i) * 0.618034);
    // Points are closest together where the ray comes closest to the light.
    float beside = 0.0, closest = 0.0, from = 0.0, to = 0.0;
    if (kind != 0) {
      closest = dot(a.xyz - eye, ray);
      beside = max(length(eye + ray * closest - a.xyz), 1.0);
      from = atan(-closest / beside);
      to = atan((end - closest) / beside);
    }
    vec3 sum = vec3(0.0);
    for (int s = 0; s < STEPS; s++) {
      float k = (float(s) + shift) / float(STEPS), t, stands;
      if (kind == 0) {
        t = k * end;
        stands = end / float(STEPS);
      } else {
        float angle = mix(from, to, k), rise = beside * tan(angle);
        t = clamp(closest + rise, 0.0, end);
        stands = (to - from) / float(STEPS) * (beside * beside + rise * rise) / beside;
      }
      vec3 P = eye + ray * t, away = b.xyz;
      float light = 1.0;
      if (kind != 0) {
        vec3 L = a.xyz - P;
        away = -L / max(length(L), 1e-3);
        if (kind == 3) {
          float area = 4.0 * length(cross(sceneData(3, i).xyz, sceneData(4, i).xyz));
          light = PI * area * max(dot(away, b.xyz), 0.0) / (PI * dot(L, L) + area);
        } else light = pointFalloff(kind, L, b.xyz, sceneData(3, i).w, sceneData(4, i).w);
      }
      if (light <= 0.0) continue;
      if (count > 0) {
        int tile = int(b.w);
        if (count == 6) tile += cubeFace(P - sceneData(6, i).xyz);
        if (!open(tile, P)) continue;
      }
      sum += light * phase(dot(-ray, away)) * thick(P.y) * through(eye, ray, t) * stands;
    }
    beams += sum * c.rgb * uHaze.x * uHaze.y;
  }
  vec3 light = seen.rgb * left + uAir * (1.0 - left) + beams;
  // Beams in front of nothing need cover, or the composite would cut them off.
  float cover = max(1.0 - left * (1.0 - seen.a), min(max(beams.r, max(beams.g, beams.b)), 1.0));
  o = vec4(light, cover);
}`;

/** The picture in `sample` seen through the haze, in `out`. The depth stays that of `sample`. */
export function drawHaze(
  gpu: Gpu,
  shared: SharedUniforms,
  haze: NonNullable<SceneFrame["haze"]>,
  view: LensView,
  sample: Target,
  range: { near: number; far: number },
  floor: number | undefined,
  out: Target,
) {
  const q = view.projection;
  const [r, g, b, a] = haze.color;
  const air = lightOf([toLinear(r), toLinear(g), toLinear(b)]).map((v) => v * a);
  gpu.pass(
    HAZE,
    {
      uSceneData: shared.uSceneData.value,
      uShadowAtlas: shared.uShadowAtlas.value,
      uLightCount: shared.uLightCount.value,
      uTileRow: shared.uTileRow.value,
      uTurn: shared.uTurn.value,
      uTex: sample.texture,
      uDepth: sample.target.depthTexture,
      uWorld: view.world as number[],
      uLens: [q[0], q[5], q[8], q[9]] as number[],
      uRange: [range.near, range.far],
      uFloorAt: floor === undefined ? [0, 0, 0] : floorNearness(view, floor),
      uAir: air,
      uHaze: [-Math.log(1 - Math.min(haze.density, 0.9999)) / 1000, haze.beams, haze.forward],
      // Thinned out to a twentieth at the top of the layer.
      uLayer: haze.layer ? [haze.layer.y, Math.max(haze.layer.depth, 1) / 3] : [0, 0],
    } satisfies Uniforms,
    out,
  );
}

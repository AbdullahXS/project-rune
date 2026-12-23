/**
 * A floor that shows only shadow and reflection, so what lies behind stays. Its shadow is the share
 * of the floor's light that does not arrive: from each light, and from a patch of sky whose width is
 * the floor's softness.
 */
import type { SceneFrame } from "@rune/motion";
import {
  CustomBlending,
  GLSL3,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  type Texture,
  Vector4,
} from "three";
import { SHADOWS } from "./shader.ts";
import type { SharedUniforms } from "./shadows.ts";

const VERTEX = `
out vec3 vWorld;
out float vDepth;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 view = viewMatrix * world;
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = `
precision highp float;
precision highp int;
precision highp sampler2D;
${SHADOWS}
in vec3 vWorld;
in float vDepth;
out vec4 o;
uniform float uStrength;
uniform float uReflect;
uniform float uSoft;
/* Weight of the sky, and its tile (-1: none). */
uniform vec2 uSky;
uniform float uSkySize;
uniform sampler2D uImage;
uniform highp sampler2D uImageDepth;
uniform vec4 uRange;
uniform vec2 uScatter;
uniform float uBlur;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec3 P = vWorld, N = vec3(0.0, 1.0, 0.0);
  float total = 0.0, arrives = 0.0;
  for (int i = 0; i < uLightCount; i++) {
    vec4 a = sceneData(0, i), b = sceneData(1, i), c = sceneData(2, i);
    int kind = int(a.w);
    float weight;
    if (kind == 0) weight = max(-b.y, 0.0) * 0.31831;
    else {
      vec3 to = a.xyz - P;
      vec3 L = normalize(to);
      if (kind == 3) {
        float area = 4.0 * length(cross(sceneData(3, i).xyz, sceneData(4, i).xyz));
        weight = area * max(L.y, 0.0) * max(dot(-L, b.xyz), 0.0)
          / (3.14159 * dot(to, to) + area);
      } else {
        weight = pointFalloff(kind, to, b.xyz, sceneData(3, i).w, sceneData(4, i).w)
          * max(L.y, 0.0) * 0.31831;
      }
    }
    weight *= luma(c.rgb);
    if (weight <= 0.0) continue;
    total += weight;
    arrives += weight * lightShadow(i, P, N);
  }
  if (uSky.y >= 0.0 && uSky.x > 0.0) {
    total += uSky.x;
    arrives += uSky.x * shadowTile(int(uSky.y), P, N, uSkySize);
  }
  float shadow = total > 0.0 ? uStrength * clamp(1.0 - arrives / total, 0.0, 1.0) : 0.0;

  vec3 reflected = vec3(0.0);
  float covered = 0.0;
  if (uReflect > 0.0) {
    vec2 size = vec2(textureSize(uImage, 0));
    vec2 uv = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size;
    float z = textureLod(uImageDepth, uv, 0.0).r;
    float near = uRange.x, far = uRange.y;
    float hit = 2.0 * near * far / (far + near - (2.0 * z - 1.0) * (far - near));
    // A rough floor blurs what is far above it, and leaves what touches it sharp.
    float height = max(hit - vDepth, 0.0);
    float spread = z < 1.0 ? height * uSoft * 0.12 * uRange.z / max(hit, 1.0) : 0.0;
    float lod = log2(max(spread * uBlur, 1.0));
    vec4 image = textureLod(uImage, uv + uScatter * spread / size, lod);
    vec3 V = normalize(cameraPosition - P);
    float k = uReflect * mix(0.55, 1.0, pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0));
    reflected = max(image.rgb, 0.0) * k;
    covered = clamp(image.a, 0.0, 1.0) * k;
  }
  o = vec4(reflected, covered + shadow * (1.0 - covered));
}`;

export interface GroundPass {
  sky: { weight: number; tile: number; size: number };
  /** The mirrored picture and its depth; null without reflection. */
  image: Texture | null;
  imageDepth: Texture | null;
  near: number;
  far: number;
  /** Focal length of the camera in pixels. */
  focal: number;
}

export class Ground {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor(shared: SharedUniforms) {
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...shared,
        uStrength: { value: 0 },
        uReflect: { value: 0 },
        uSoft: { value: 0 },
        uSky: { value: [0, -1] },
        uSkySize: { value: 0 },
        uImage: { value: null },
        uImageDepth: { value: null },
        uRange: { value: new Vector4() },
      },
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrixWorldAutoUpdate = false;
  }

  set(
    ground: NonNullable<SceneFrame["ground"]>,
    center: [number, number, number],
    size: number,
    pass: GroundPass,
  ) {
    const m = this.mesh.matrixWorld;
    m.makeScale(size, 1, size).setPosition(center[0], ground.y, center[2]);
    const u = this.mesh.material.uniforms;
    u.uStrength!.value = ground.shadow;
    u.uReflect!.value = ground.reflection;
    u.uSoft!.value = ground.softness;
    u.uSky!.value = [pass.sky.weight, pass.sky.tile];
    u.uSkySize!.value = pass.sky.size;
    u.uImage!.value = pass.image;
    u.uImageDepth!.value = pass.imageDepth;
    (u.uRange!.value as Vector4).set(pass.near, pass.far, pass.focal, 0);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

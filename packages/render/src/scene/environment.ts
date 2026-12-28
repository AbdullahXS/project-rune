/** Light from all around: the studio sets and picture files, filtered for every roughness. */
import type { RuneDocument } from "@rune/document";
import type { SceneFrame } from "@rune/motion";
import {
  BackSide,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Mesh,
  PMREMGenerator,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { pictureSky, type Sky } from "../trace/sky.ts";
import type { RenderAssets } from "../types.ts";
import { readLight } from "./light-file.ts";
import { type Panel, type Preset, panelAxes, STUDIO_SETS, shown } from "./studio-sets.ts";

const PANELS = 8;
const VERTEX = `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = `
uniform vec3 uTop, uHorizon, uFloor;
uniform vec3 uMiddle[${PANELS}], uRight[${PANELS}], uUp[${PANELS}], uLight[${PANELS}];
/* soft, fall, round */
uniform vec3 uEdge[${PANELS}];
uniform int uCount;
uniform float uGain;
varying vec3 vDirection;
void main() {
  vec3 d = normalize(vDirection);
  vec3 sum = d.y >= 0.0
    ? mix(uHorizon, uTop, pow(d.y, 0.6))
    : mix(uHorizon, uFloor, min(1.0, -d.y * 3.0));
  for (int i = 0; i < uCount; i++) {
    float t = dot(d, uMiddle[i]);
    if (t <= 0.0) continue;
    vec2 p = abs(vec2(dot(d, uRight[i]), dot(d, uUp[i])) / t);
    float edge = 1.0 - uEdge[i].x;
    float cover = uEdge[i].z > 0.5
      ? 1.0 - smoothstep(edge, 1.0, length(p))
      : (1.0 - smoothstep(edge, 1.0, p.x)) * (1.0 - smoothstep(edge, 1.0, p.y));
    sum += uLight[i] * cover * (1.0 - uEdge[i].y * min(1.0, dot(p, p) * 0.5));
  }
  gl_FragColor = vec4(sum * uGain, 1.0);
}`;

export interface Surroundings {
  texture: WebGLRenderTarget["texture"];
  /** What a white matte floor shows of it, at intensity 1: the weight of the sky in its shadow. */
  sky: number;
}

interface Picture {
  data: DataTexture;
  bottomUp: boolean;
  /** Made when paths are traced to it. */
  table?: Sky;
  sky: number;
}

type Source = SceneFrame["environment"]["source"];

const shaOf = (doc: RuneDocument, assetId: string) => {
  const asset = doc.assets[assetId];
  return asset && "storage" in asset ? (asset.storage as { sha256: string }).sha256 : assetId;
};

export class Environments {
  private readonly pictures = new Map<string, Picture>();
  private readonly made = new Map<
    string,
    { target: WebGLRenderTarget; sky: number; used: number }
  >();
  private frame = 0;

  private readonly three: WebGLRenderer;

  constructor(three: WebGLRenderer) {
    this.three = three;
  }

  get bytes() {
    let sum = 0;
    for (const { target } of this.made.values()) sum += target.width * target.height * 8;
    return sum;
  }

  /** Reads an `.hdr` or `.exr` file. False when it is not on this device or cannot be read. */
  async load(
    doc: RuneDocument,
    assetId: string,
    host: RenderAssets,
    max: number,
  ): Promise<boolean> {
    const sha = shaOf(doc, assetId);
    if (this.pictures.has(sha)) return true;
    try {
      const blob = await host.file?.(assetId);
      if (!blob) return false;
      // Checks size and header first: three's reader never returns from a header cut short.
      const { read, width, height, bottomUp } = readLight(new Uint8Array(await blob.arrayBuffer()));
      if (width > max || height > max) return false;
      const { format = RGBAFormat } = read as { format?: DataTexture["format"] };
      const data = new DataTexture(
        read.data as Uint16Array,
        width,
        height,
        format as typeof RGBAFormat,
        read.type,
      );
      data.mapping = EquirectangularReflectionMapping;
      data.minFilter = data.magFilter = LinearFilter;
      data.flipY = !bottomUp;
      data.needsUpdate = true;
      this.pictures.set(sha, {
        data,
        bottomUp,
        sky: skyOf(read as Parameters<typeof skyOf>[0], bottomUp),
      });
      return true;
    } catch {
      return false;
    }
  }

  get(doc: RuneDocument, source: Source): Surroundings | null {
    if (source.kind === "none") return null;
    const key = source.kind === "studio" ? source.preset : shaOf(doc, source.assetId);
    let entry = this.made.get(key);
    if (!entry) {
      const picture = source.kind === "asset" ? this.pictures.get(key) : null;
      if (picture === undefined) return null;
      const pmrem = new PMREMGenerator(this.three);
      if (picture) {
        entry = { target: pmrem.fromEquirectangular(picture.data), sky: picture.sky, used: 0 };
      } else {
        entry = { ...this.studio(pmrem, (source as { preset: Preset }).preset), used: 0 };
      }
      pmrem.dispose();
      this.made.set(key, entry);
    }
    entry.used = this.frame;
    return { texture: entry.target.texture, sky: entry.sky };
  }

  /** A loaded picture as a table to aim light paths with. */
  sky(doc: RuneDocument, source: Source): Sky | null {
    const picture = source.kind === "asset" ? this.pictures.get(shaOf(doc, source.assetId)) : null;
    if (!picture) return null;
    const { data, bottomUp } = picture;
    const {
      width,
      height,
      data: values,
    } = data.image as unknown as {
      width: number;
      height: number;
      data: ArrayLike<number>;
    };
    picture.table ??= pictureSky({ data: values, width, height, type: data.type, bottomUp });
    return picture.table;
  }

  private studio(pmrem: PMREMGenerator, preset: Preset) {
    const set = STUDIO_SETS[preset];
    const gain = set.level / shown(set, [0, 0, 1]);
    const vectors = (read: (p: Panel) => number[]) =>
      Array.from({ length: PANELS }, (_, i) =>
        new Vector3().fromArray(set.panels[i] ? read(set.panels[i]) : [0, 0, 0]),
      );
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: BackSide,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uTop: { value: new Vector3(...set.top) },
        uHorizon: { value: new Vector3(...set.horizon) },
        uFloor: { value: new Vector3(...set.floor) },
        uMiddle: { value: vectors((p) => panelAxes(p).middle) },
        uRight: { value: vectors((p) => panelAxes(p).right) },
        uUp: { value: vectors((p) => panelAxes(p).up) },
        uLight: { value: vectors((p) => p.light) },
        uEdge: { value: vectors((p) => [p.soft, p.fall, p.round ? 1 : 0]) },
        uCount: { value: set.panels.length },
        uGain: { value: gain },
      },
    });
    const scene = new Scene();
    const sphere = new Mesh(new SphereGeometry(10, 128, 64), material);
    scene.add(sphere);
    const target = pmrem.fromScene(scene, 0, 0.1, 100, { size: 512 });
    sphere.geometry.dispose();
    material.dispose();
    return { target, sky: shown(set, [0, 1, 0]) * gain };
  }

  endFrame() {
    for (const [key, entry] of this.made) {
      if (this.frame - entry.used < 90) continue;
      entry.target.dispose();
      this.made.delete(key);
    }
    this.frame++;
  }

  /** Forgets the filtered copies; loaded files stay and are filtered again. */
  reset() {
    for (const { target } of this.made.values()) target.dispose();
    this.made.clear();
  }

  dispose() {
    this.reset();
    for (const { data } of this.pictures.values()) data.dispose();
    this.pictures.clear();
  }
}

/** Upward light of an equirectangular picture, as a white floor would show it. */
function skyOf(
  read: { data: Float32Array | Uint16Array; width: number; height: number; type: number },
  bottomUp: boolean,
): number {
  const channels = read.data.length / (read.width * read.height);
  const value = (i: number) =>
    read.type === HalfFloatType
      ? DataUtils.fromHalfFloat(read.data[i] as number)
      : read.type === FloatType
        ? (read.data[i] as number)
        : 0;
  const step = Math.max(1, Math.floor(read.width / 256));
  let sum = 0;
  let weight = 0;
  for (let y = 0; y < read.height; y += step) {
    const row = bottomUp ? read.height - 1 - y : y;
    const theta = ((row + 0.5) / read.height) * Math.PI;
    const up = Math.cos(theta);
    if (up <= 0) continue;
    const solid = Math.sin(theta) * up;
    for (let x = 0; x < read.width; x += step) {
      const i = (y * read.width + x) * channels;
      const luma =
        channels >= 3
          ? 0.2126 * value(i) + 0.7152 * value(i + 1) + 0.0722 * value(i + 2)
          : value(i);
      sum += luma * solid;
      weight += solid;
    }
  }
  // A uniform sky of brightness L gives L.
  return weight ? sum / weight : 0;
}

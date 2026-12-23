/** The shadow atlas and the data texture that tells the shader about lights and tiles. */
import {
  type Camera,
  DataTexture,
  DepthTexture,
  DoubleSide,
  FloatType,
  NearestFilter,
  PerspectiveCamera,
  RedFormat,
  RGBAFormat,
  type Scene,
  ShaderMaterial,
  type Texture,
  UnsignedByteType,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import type { Light, ShadowView } from "./lights.ts";
import type { V3 } from "./volume.ts";

const WIDTH = 8;

export interface PackedLight {
  light: Light;
  source: V3;
  views: ShadowView[];
}

/** Uniforms every lit material and the floor share; their values change from render to render. */
export function sharedUniforms() {
  return {
    uSceneData: { value: null as Texture | null },
    uShadowAtlas: { value: null as Texture | null },
    uLightCount: { value: 0 },
    uTileRow: { value: 0 },
    uTurn: { value: 0 },
    uSpread: { value: 0 },
    uLtc1: { value: null as Texture | null },
    uLtc2: { value: null as Texture | null },
    uCameraWorld: { value: null as unknown },
    uProjection: { value: null as unknown },
    uDome: { value: new Vector4(0, 1, 0, -1) },
    uFloor: { value: [0, 0] },
    uBehind: { value: null as Texture | null },
    uNearness: { value: null as Texture | null },
    uScatter: { value: [0, 0] },
    uBlur: { value: 1 },
  };
}
export type SharedUniforms = ReturnType<typeof sharedUniforms>;

const DEPTH_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  #include <begin_vertex>
  #include <project_vertex>
}`;

/** See-through surfaces cast lighter shadows: each render drops its own share of their pixels. */
const DEPTH_FRAGMENT = `
uniform float uCoverage;
uniform float uTurn;
uniform sampler2D uAlpha;
uniform bool uHasAlpha;
varying vec2 vUv;
void main() {
  float coverage = uCoverage * (uHasAlpha ? texture2D(uAlpha, vUv).g : 1.0);
  if (coverage < 0.999) {
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
    if (n >= coverage) discard;
  }
  gl_FragColor = vec4(1.0);
}`;

export function depthMaterial(shared: SharedUniforms, coverage: number, alpha: Texture | null) {
  return new ShaderMaterial({
    vertexShader: DEPTH_VERTEX,
    fragmentShader: DEPTH_FRAGMENT,
    uniforms: {
      uCoverage: { value: coverage },
      uTurn: shared.uTurn,
      uAlpha: { value: alpha },
      uHasAlpha: { value: alpha !== null },
    },
    side: DoubleSide,
    colorWrite: false,
  });
}

export class Shadows {
  private data: DataTexture | null = null;
  private atlas: WebGLRenderTarget | null = null;
  private readonly camera = new PerspectiveCamera();
  private drawn = "";

  private readonly shared: SharedUniforms;

  constructor(shared: SharedUniforms) {
    this.shared = shared;
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
  }

  get bytes() {
    const size = this.atlas?.width ?? 0;
    // 32-bit depth and the one-byte colour a render target cannot do without.
    return size * size * 5 + (this.data?.image.data?.byteLength ?? 0);
  }

  /** Makes room for `tiles` maps of about `wanted` pixels a side. */
  private layout(tiles: number, wanted: number, max: number) {
    const grid = Math.ceil(Math.sqrt(Math.max(1, tiles)));
    const size = Math.min(grid * wanted, max, 8192);
    if (this.atlas?.width !== size) {
      this.atlas?.dispose();
      const depth = new DepthTexture(size, size, FloatType);
      depth.minFilter = depth.magFilter = NearestFilter;
      this.atlas = new WebGLRenderTarget(size, size, {
        format: RedFormat,
        type: UnsignedByteType,
        depthTexture: depth,
        generateMipmaps: false,
      });
      this.drawn = "";
      this.shared.uShadowAtlas.value = depth;
    }
    return { grid, tile: Math.floor(size / grid), size };
  }

  private rows(count: number): Float32Array {
    const height = Math.max(8, 2 ** Math.ceil(Math.log2(count + 1)));
    if (!this.data || this.data.image.height < height) {
      this.data?.dispose();
      const values = new Float32Array(WIDTH * height * 4);
      this.data = new DataTexture(values, WIDTH, height, RGBAFormat, FloatType);
      this.data.minFilter = this.data.magFilter = NearestFilter;
      this.shared.uSceneData.value = this.data;
    }
    return this.data.image.data as Float32Array;
  }

  /** A new frame: its maps are drawn whatever the last one held. */
  begin() {
    this.drawn = "";
  }

  /**
   * Writes one render's lights and draws their maps. `extra` are views that belong to no light (the
   * dome direction, the floor's sky) and follow the lights' tiles. `casters` is skipped when
   * nothing differs from the last render. Returns the first extra tile.
   */
  draw(
    three: WebGLRenderer,
    scene: Scene,
    lights: PackedLight[],
    extra: ShadowView[],
    options: { tile: number; max: number; content: string },
  ): number {
    const views = [...lights.flatMap((l) => l.views), ...extra];
    const { grid, tile, size } = views.length
      ? this.layout(views.length, options.tile, options.max)
      : { grid: 1, tile: 1, size: 1 };
    const values = this.rows(lights.length + views.length);
    values.fill(0);
    let next = 0;
    lights.forEach(({ light, source, views: own }, i) => {
      const row = [
        [...light.position, light.kind],
        [...light.direction, next],
        [...light.color, own.length],
        [...light.halfWidth, light.cosOuter],
        [...light.halfHeight, light.cosInner],
        [light.size, 0, 0, 0],
        [...source, 0],
      ];
      values.set(row.flat(), i * WIDTH * 4);
      next += own.length;
    });
    const cell = (i: number) => [(i % grid) * tile, Math.floor(i / grid) * tile] as const;
    views.forEach((view, i) => {
      const [x, y] = cell(i);
      const row = (lights.length + i) * WIDTH * 4;
      values.set(view.matrix, row);
      values.set([x / size, y / size, tile / size, view.perspective ? 1 : 0], row + 16);
      values.set([view.near, view.far, view.span, tile], row + 20);
    });
    (this.data as DataTexture).needsUpdate = true;
    this.shared.uLightCount.value = lights.length;
    this.shared.uTileRow.value = lights.length;

    const signature = `${options.content}|${tile}|${views.map((v) => v.matrix.join()).join(";")}`;
    if (views.length && signature !== this.drawn) {
      const atlas = this.atlas as WebGLRenderTarget;
      atlas.scissorTest = false;
      atlas.viewport.set(0, 0, size, size);
      three.setRenderTarget(atlas);
      three.clear(true, true, false);
      views.forEach((view, i) => {
        const [x, y] = cell(i);
        atlas.viewport.set(x, y, tile, tile);
        atlas.scissor.set(x, y, tile, tile);
        atlas.scissorTest = true;
        three.setRenderTarget(atlas);
        this.camera.projectionMatrix.fromArray(view.matrix);
        three.render(scene, this.camera as Camera);
      });
      this.drawn = signature;
    }
    return lights.reduce((n, l) => n + l.views.length, 0);
  }

  dispose() {
    this.atlas?.dispose();
    this.data?.dispose();
    this.atlas = null;
    this.data = null;
    this.drawn = "";
    this.shared.uSceneData.value = null;
    this.shared.uShadowAtlas.value = null;
  }
}

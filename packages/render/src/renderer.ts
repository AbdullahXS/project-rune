import type { RuneDocument, Vec3 } from "@rune/document";
import { frameAt, type SceneFrame } from "@rune/motion";
import { Compositor } from "./compositor.ts";
import { FluidRenderer } from "./fluid/fluid-renderer.ts";
import { Footage } from "./footage/footage.ts";
import { Gpu, type Target } from "./gpu/gpu.ts";
import { PRESENT } from "./gpu/passes.ts";
import { ParticleRenderer } from "./particles/particle-renderer.ts";
import { meetSolid, pickSolid, type SceneBox, type SceneRay, solidBox } from "./scene/pick.ts";
import { prepareScenes } from "./scene/prepare.ts";
import { SceneRenderer } from "./scene/scene-renderer.ts";
import { Solids } from "./scene/solids/index.ts";
import type { Body } from "./scene/solids/meshes.ts";
import { AssetStore } from "./sources/assets.ts";
import { Sources } from "./sources/sources.ts";
import { type RenderAssets, type Renderer, type RenderOptions, SCENE_SAMPLES } from "./types.ts";

/** The renderer behind `createRenderer`, with what the exporter also needs. */
export class CompositionRenderer implements Renderer {
  onRestored: (() => void) | null = null;
  onFootage: (() => void) | null = null;
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private doc: RuneDocument | null = null;
  private readonly gpu: Gpu;
  private readonly assets: AssetStore;
  private readonly footage: Footage;
  private readonly sources: Sources;
  private readonly compositor: Compositor;
  private readonly scenes: SceneRenderer;
  private readonly particles: ParticleRenderer;
  private readonly fluids: FluidRenderer;
  private readonly host: RenderAssets;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, assets: RenderAssets) {
    this.canvas = canvas;
    this.host = assets;
    this.gpu = new Gpu(canvas);
    this.assets = new AssetStore(assets);
    this.footage = new Footage(assets, this.gpu);
    this.footage.onArrived = () => this.onFootage?.();
    this.sources = new Sources(this.gpu, this.assets, this.footage);
    this.scenes = new SceneRenderer(this.gpu, this.assets, new Solids());
    this.particles = new ParticleRenderer(this.gpu, this.sources);
    this.fluids = new FluidRenderer(this.gpu, this.assets);
    this.compositor = new Compositor(
      this.gpu,
      this.sources,
      this.assets,
      this.scenes,
      this.particles,
      this.fluids,
    );
    // Registered after three's own listeners, so its state is rebuilt when ours runs.
    canvas.addEventListener("webglcontextlost", this.freeOnLoss);
    canvas.addEventListener("webglcontextrestored", this.restored);
  }

  get limits() {
    return this.gpu.limits;
  }

  /** Graphics memory in use, in bytes. */
  get memory() {
    return {
      buffers: this.gpu.bytes,
      sources: this.sources.bytes,
      scenes: this.scenes.bytes,
      simulation: this.particles.bytes + this.fluids.bytes,
    };
  }

  get lost() {
    return this.gpu.lost;
  }

  /**
   * Resolves once the graphics chip answers again, false if it does not within `patience`
   * milliseconds. Drivers reset now and then, above all when several programs use the chip.
   */
  async alive(patience: number): Promise<boolean> {
    const until = performance.now() + patience;
    while (this.gpu.lost) {
      if (performance.now() > until) return false;
      await new Promise((done) => setTimeout(done, 50));
    }
    return true;
  }

  /** Freed while the context is lost: afterwards the old handles may not even be deleted. */
  private readonly freeOnLoss = () => this.scenes.reset();

  private readonly restored = () => {
    this.gpu.reset();
    this.sources.reset(false);
    this.footage.reset();
    this.scenes.reset();
    this.particles.reset();
    this.fluids.reset();
    this.onRestored?.();
  };

  /** The last picture shows smoke at an earlier moment, because `patience` ran out. */
  get behind() {
    return this.fluids.behind;
  }

  setDocument(doc: RuneDocument): void {
    this.doc = doc;
    this.scenes.maker.setDocument(doc);
  }

  async prepare(compositionId: string): Promise<{ missing: string[] }> {
    const { doc } = this;
    if (!doc) return { missing: [] };
    const [{ missing }, footage, scenes] = await Promise.all([
      this.assets.prepare(doc, compositionId),
      this.footage.prepare(doc, compositionId),
      prepareScenes(doc, compositionId, this.host, this.scenes, this.gpu.limits.maxSize),
    ]);
    return { missing: [...new Set([...missing, ...footage, ...scenes])] };
  }

  pick(scene: SceneFrame, ray: SceneRay): string | null {
    return pickSolid(this.scenes.maker, scene, ray);
  }

  meet(scene: SceneFrame, ray: SceneRay): { id: string; point: Vec3 } | null {
    return meetSolid(this.scenes.maker, scene, ray);
  }

  boxOf(scene: SceneFrame, objectId: string): SceneBox | null {
    const solid = scene.solids.find((o) => o.id === objectId);
    return solid ? solidBox(this.scenes.maker, solid) : null;
  }

  meshOf(scene: SceneFrame, objectId: string, after: boolean): Body | null {
    const shape = scene.solids.find((o) => o.id === objectId)?.shape;
    if (!shape) return null;
    return this.scenes.maker.body(shape.type === "modified" && !after ? shape.base : shape);
  }

  modifierProblems(scene: SceneFrame, objectId: string): ReadonlyMap<number, string> {
    const solid = scene.solids.find((o) => o.id === objectId);
    return solid ? this.scenes.maker.problems(solid.shape) : new Map();
  }

  async ready(compositionId: string, time: number): Promise<void> {
    const { doc } = this;
    const comp = doc?.compositions?.[compositionId];
    if (doc && comp) await this.footage.ready(doc, frameAt(doc, comp, time));
  }

  render(compositionId: string, time: number, options: RenderOptions): void {
    const comp = this.doc?.compositions?.[compositionId];
    if (!comp || this.gpu.lost) return;
    const max = this.gpu.limits.maxSize;
    const scale = Math.min(options.scale, max / comp.width, max / comp.height);
    const width = Math.max(1, Math.round(comp.width * scale));
    const height = Math.max(1, Math.round(comp.height * scale));
    this.gpu.resize(width, height);
    this.footage.want(this.doc as RuneDocument, frameAt(this.doc as RuneDocument, comp, time));
    this.withFrame(compositionId, time, { ...options, scale }, width, height, (target) => {
      this.gpu.pass(PRESENT, { uTex: target.texture, uOpaque: 0, uDither: 1 }, null);
    });
  }

  /** Draws a moment and hands the float buffer to `use`; it is only valid inside. */
  withFrame(
    compositionId: string,
    time: number,
    options: RenderOptions,
    width: number,
    height: number,
    use: (target: Target, gpu: Gpu) => void,
  ): void {
    const { doc, gpu } = this;
    const comp = doc?.compositions?.[compositionId];
    if (!doc || !comp) return;
    this.fluids.beginFrame();
    try {
      const target = this.compositor.draw(doc, frameAt(doc, comp, time), {
        scale: options.scale,
        width,
        height,
        samples: options.samples,
        sceneSamples: options.sceneSamples ?? SCENE_SAMPLES.preview,
        transparent: options.transparent ?? false,
        traced: options.traced,
        guides: options.guides,
        ...(options.patience !== undefined && { patience: options.patience }),
      });
      use(target, gpu);
    } finally {
      gpu.endFrame();
      this.sources.endFrame();
      this.scenes.endFrame();
    }
  }

  /**
   * Follows more light paths of the scenes in the last picture drawn with `traced`, for about so
   * many milliseconds. 1 when they are finished; draw again to see them.
   */
  refine(patience: number): Promise<number> {
    return this.scenes.traces.refine(patience);
  }

  /** Also gives the graphics context back; only for a canvas nobody will draw on again. */
  release(): void {
    const { gpu } = this;
    this.dispose();
    gpu.three.forceContextLoss();
  }

  reopenFootage(): void {
    this.footage.reopen();
  }

  dispose(): void {
    this.canvas.removeEventListener("webglcontextlost", this.freeOnLoss);
    this.canvas.removeEventListener("webglcontextrestored", this.restored);
    this.onRestored = null;
    this.onFootage = null;
    this.footage.dispose();
    this.sources.reset();
    this.scenes.dispose();
    this.particles.dispose();
    this.fluids.dispose();
    this.assets.dispose();
    this.gpu.dispose();
  }
}

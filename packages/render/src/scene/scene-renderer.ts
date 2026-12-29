/**
 * Draws one 3D scene: the average of many renders, each with its own point on the lens, on every
 * light and of the dome, its own sub-pixel shift and moment of the shutter. The points are fixed,
 * so a frame is the same picture every time.
 */
import type { RuneDocument } from "@rune/document";
import type { SceneFrame } from "@rune/motion";
import { Color, Matrix4, PerspectiveCamera, Plane, Scene, type Texture, Vector3 } from "three";
import { RectAreaLightTexturesLib } from "three/examples/jsm/lights/RectAreaLightTexturesLib.js";
import type { Gpu, Target } from "../gpu/gpu.ts";
import type { AssetStore } from "../sources/assets.ts";
import { AVERAGE, canTrace, Traces } from "../trace/index.ts";
import type { TraceOptions } from "../trace/options.ts";
import { Environments, type Surroundings } from "./environment.ts";
import { Ground } from "./ground.ts";
import { drawGrid, drawOutline, type SceneGuides } from "./guides.ts";
import { drawHaze } from "./haze.ts";
import { floorNearness, type LensView, lensFill, lensShare, lensView, mirrorView } from "./lens.ts";
import {
  describeLight,
  directionView,
  type Light,
  needsCube,
  type Reach,
  shadowSource,
  shadowViews,
} from "./lights.ts";
import { type FramePictures, Maps, type MapUse } from "./maps.ts";
import { type LoadedMaps, Materials, type Surface } from "./materials.ts";
import { type Drawn, Objects, shown } from "./objects.ts";
import { ADD, BACKDROP, BEHIND, DEVELOP, FILL, NEARNESS } from "./passes.ts";
import { byMoment, CONTACT_FROM, renderCount } from "./plan.ts";
import { type Sight, sightOf } from "./reach.ts";
import { disk, STREAM, sample2, sphere } from "./sequence.ts";
import { type PackedLight, Shadows, sharedUniforms } from "./shadows.ts";
import type { SolidMaker } from "./solids.ts";
import type { Preset } from "./studio-sets.ts";
import { Targets } from "./targets.ts";
import { inverseNeutral, toLinear } from "./tone.ts";
import { unit, type V3 } from "./volume.ts";

export interface SceneRequest {
  /** The scene at the middle of the shutter: what its surfaces show. */
  frame: SceneFrame;
  /** Moments spread over the open shutter; just `[frame]` when nothing moves. */
  moments: readonly SceneFrame[];
  width: number;
  height: number;
  /** Renders to average. */
  samples: number;
  /** The layers below, seen from the view: display colour, first row at the top. For glass. */
  backdrop: (() => Target) | null;
  /** Draws the compositions shown on surfaces. */
  pictures: FramePictures;
  /** Follows light paths instead; until the first are there the picture is the usual one. */
  traced?: TraceOptions;
  /** Drawn over the picture while somebody works on the scene; never for an export. */
  guides?: SceneGuides;
}

const MAP_USES: Record<keyof SceneFrame["materials"][string]["maps"], MapUse> = {
  color: "color",
  normal: "normal",
  roughness: "value",
  metalness: "value",
  emissive: "color",
  opacity: "mask",
};
/** Pushes the clip plane of the mirror out of the way while the scene itself is drawn. */
const NOWHERE = 1e12;

interface Run {
  request: SceneRequest;
  count: number;
  environment: Surroundings | null;
  contact: boolean;
  sample: Target;
  accumulate: Target;
  backdrop: Target | null;
}

interface Moment {
  frame: SceneFrame;
  key: string;
  sight: Sight;
  lights: { light: Light; cube: boolean }[];
}

export class SceneRenderer {
  private readonly shared = sharedUniforms();
  private readonly scene = new Scene();
  private readonly floor = new Scene();
  private readonly camera = new PerspectiveCamera();
  private readonly materials: Materials;
  private readonly objects: Objects;
  private readonly maps: Maps;
  private readonly environments: Environments;
  private readonly shadows: Shadows;
  private readonly targets = new Targets();
  private readonly ground: Ground;
  readonly traces: Traces;
  private readonly cameraWorld = new Matrix4();
  private readonly projection = new Matrix4();
  private readonly clip = new Plane(new Vector3(0, 1, 0), NOWHERE);
  /** Grows whenever models, logos or lights have been loaded, for caches of pictures of scenes. */
  loads = 0;
  private prepared = false;
  private used = false;

  private readonly gpu: Gpu;
  readonly maker: SolidMaker;

  constructor(gpu: Gpu, assets: AssetStore, maker: SolidMaker) {
    this.gpu = gpu;
    this.maker = maker;
    this.materials = new Materials(this.shared);
    this.objects = new Objects(this.scene, this.materials);
    this.maps = new Maps(gpu, assets);
    this.environments = new Environments(gpu.three);
    this.shadows = new Shadows(this.shared);
    this.ground = new Ground(this.shared);
    this.traces = new Traces(gpu);
    this.floor.add(this.ground.mesh);
    this.floor.matrixWorldAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
    this.shared.uCameraWorld.value = this.cameraWorld;
    this.shared.uProjection.value = this.projection;
  }

  get environment() {
    return this.environments;
  }

  get bytes() {
    return (
      this.targets.bytes +
      this.shadows.bytes +
      this.maps.bytes +
      this.environments.bytes +
      this.traces.bytes
    );
  }

  private ready() {
    if (this.prepared) return;
    RectAreaLightTexturesLib.init();
    // The tables of linearly transformed cosines, for exact light from panels.
    const tables = RectAreaLightTexturesLib as unknown as Record<string, Texture>;
    this.shared.uLtc1.value = tables.LTC_FLOAT_1 ?? null;
    this.shared.uLtc2.value = tables.LTC_FLOAT_2 ?? null;
    this.prepared = true;
  }

  /** Draws the scene into `out`: premultiplied display colour, first row at the top. */
  render(doc: RuneDocument, request: SceneRequest, out: Target): void {
    this.ready();
    this.used = true;
    const { gpu, shared } = this;
    const { three } = gpu;
    const { frame, width, height, moments } = request;
    // Surfaces first: a composition on one may draw another scene with this same renderer.
    const maps = this.load(doc, request);
    if (request.traced && canTrace(frame) && this.traced(doc, request, maps, out)) return;
    const count = renderCount(frame, request.samples, moments.length > 1);
    const environment =
      frame.environment.intensity > 0 ? this.environments.get(doc, frame.environment.source) : null;
    const glass = Object.values(frame.materials).some((m) => m.transmission > 0);
    let backdrop: Target | null = null;
    if (glass && request.backdrop) {
      const below = request.backdrop();
      backdrop = this.targets.get("backdrop", width, height, "depth");
      gpu.pass(BACKDROP, { uTex: below.texture }, backdrop);
      gpu.release(below);
    }
    const run: Run = {
      request,
      count,
      environment,
      contact: environment !== null && count >= CONTACT_FROM,
      sample: this.targets.get("sample", width, height, "depth"),
      accumulate: gpu.acquire(width, height, "float"),
      backdrop,
    };
    gpu.clear(run.accumulate);
    this.scene.environment = environment?.texture ?? null;
    this.shadows.begin();
    shared.uSpread.value = 1 / Math.sqrt(count);
    shared.uBlur.value = 1 / Math.sqrt(count);
    three.clippingPlanes = frame.ground?.reflection ? [this.clip] : [];
    let drawn = 0;
    byMoment(count, moments.length).forEach((renders, i) => {
      if (!renders.length) return;
      const moment = this.moment(moments[i] as SceneFrame, `${i}`, maps, run);
      for (const sample of renders) {
        this.sample(run, moment, sample);
        // A long export must not sit in one command buffer until the system gives up on it.
        if (++drawn % 8 === 0) three.getContext().flush();
      }
    });
    three.clippingPlanes = [];
    this.develop(run.accumulate, frame, out);
    if (request.guides) this.guides(request.guides, run, maps, out);
  }

  /** Measured from the middle of the lens and the shutter, whatever render came last. */
  private guides(
    { grid, outline }: SceneGuides,
    run: Run,
    maps: Map<string, LoadedMaps>,
    out: Target,
  ) {
    const { gpu } = this;
    const { frame, moments, width, height } = run.request;
    if (moments.length > 1) this.objects.build(frame.solids, this.maker, frame.materials, maps);
    const sight = sightOf(this.objects, frame.camera, run.request, frame.ground?.y);
    if (grid) {
      const depth = run.sample.target.depthTexture as Texture;
      drawGrid(gpu, grid, frame.camera, depth, sight, out);
    }
    if (outline?.objects.length) {
      const { blur: _blur, ...sharp } = frame.camera;
      this.look(lensView(sharp, { width, height }, sight, [0, 0], [0, 0]), sight);
      const mask = this.targets.get("mask", width, height, "plain");
      const render = () => gpu.three.render(this.scene, this.camera);
      drawOutline(gpu, outline, this.objects.drawn, mask, render, out);
    }
    gpu.three.setRenderTarget(null);
  }

  /** The average so far of a traced picture. False while there is none. */
  private traced(
    doc: RuneDocument,
    request: SceneRequest,
    maps: Map<string, LoadedMaps>,
    out: Target,
  ): boolean {
    const { gpu } = this;
    const { frame, width, height, backdrop } = request;
    const { source } = frame.environment;
    const glass = Object.values(frame.materials).some((m) => m.transmission > 0);
    const tracer = this.traces.get({
      frame,
      moments: request.moments,
      width,
      height,
      options: request.traced as TraceOptions,
      build: (moment) => {
        this.objects.build(moment.solids, this.maker, frame.materials, maps);
        return this.objects.drawn;
      },
      sky: () => {
        const light = this.environments.get(doc, source);
        if (!light) return null;
        const sky =
          source.kind === "studio"
            ? this.traces.studio(source.preset as Preset)
            : this.environments.sky(doc, source);
        return sky && { sky, weight: light.sky };
      },
      backdrop:
        glass && backdrop
          ? (into) => {
              const below = backdrop();
              gpu.pass(BACKDROP, { uTex: below.texture }, into);
              gpu.release(below);
            }
          : null,
    });
    if (tracer.blank) return false;
    const { texture, count, ahead } = tracer.show();
    const average = gpu.acquire(width, height, "float");
    gpu.pass(AVERAGE, { uTex: texture, uCount: count, uAhead: ahead }, average);
    this.develop(average, frame, out);
    return true;
  }

  private develop(light: Target, frame: SceneFrame, out: Target) {
    const { gpu } = this;
    const background = frame.background;
    gpu.pass(
      DEVELOP,
      {
        uTex: light.texture,
        uBackground: background
          ? [
              ...[0, 1, 2].map((i) => toLinear(background[i] as number) * background[3]),
              background[3],
            ]
          : [0, 0, 0, 0],
      },
      out,
    );
    gpu.release(light);
    gpu.three.setRenderTarget(null);
  }

  private load(doc: RuneDocument, request: SceneRequest): Map<string, LoadedMaps> {
    const scale = request.width / request.frame.width;
    const out = new Map<string, LoadedMaps>();
    for (const [id, material] of Object.entries(request.frame.materials)) {
      const loaded: LoadedMaps = {};
      for (const [name, map] of Object.entries(material.maps)) {
        const key = name as keyof typeof MAP_USES;
        const found = this.maps.get(doc, map, MAP_USES[key], scale, request.pictures);
        if (found) loaded[key] = found;
      }
      out.set(id, loaded);
    }
    return out;
  }

  private moment(frame: SceneFrame, key: string, maps: Map<string, LoadedMaps>, run: Run): Moment {
    // Surfaces show the middle moment; only places and shapes move within the shutter.
    const materials = run.request.frame.materials;
    this.objects.build(frame.solids, this.maker, materials, maps);
    const sight = sightOf(this.objects, frame.camera, run.request, frame.ground?.y);
    const lights = frame.lights.map((l) => {
      const light = describeLight(l);
      return { light, cube: sight.reach !== null && needsCube(light, sight.reach) };
    });
    return { frame, key, sight, lights };
  }

  /** One render, added to the average. */
  private sample(run: Run, moment: Moment, i: number) {
    const { gpu, shared, camera } = this;
    const { three } = gpu;
    const { request, count, sample, environment } = run;
    const { frame, sight } = moment;
    const { width, height } = request;
    const [jx, jy] = sample2(i, STREAM.pixel);
    const fill = lensFill(frame.camera, { width, height }, sight, count);
    // Spreading adds to the blur, so the lens points stay that much further in.
    const within = fill ? 1 - lensShare(count) / 2 : 1;
    const view = lensView(
      frame.camera,
      { width, height },
      sight,
      disk(sample2(i, STREAM.lens)).map((v) => v * within) as [number, number],
      count > 1 ? [jx - 0.5, jy - 0.5] : [0, 0],
    );
    const rotation = (frame.environment.rotation * Math.PI) / 180;
    this.scene.environmentRotation.set(0, rotation, 0);
    this.scene.environmentIntensity = frame.environment.intensity;
    shared.uTurn.value = (i * 0.6180339887) % 1;
    shared.uScatter.value = disk(sample2(i, STREAM.rough));
    const near = (sight.reach?.seen.radius ?? 0) * 0.2;
    shared.uFloor.value = frame.ground ? [frame.ground.y, near] : [0, 0];
    const sky = this.light(run, moment, i);

    this.look(view, sight);
    const reflection = frame.ground?.reflection ?? 0;
    const mirror = reflection > 0 ? this.targets.get("mirror", width, height, "depth") : null;
    if (mirror && frame.ground) {
      this.clip.constant = -frame.ground.y;
      this.look(mirrorView(view, frame.ground.y), sight);
      this.clear(mirror);
      this.passes(run, moment, mirror, null);
      this.clip.constant = NOWHERE;
      this.look(view, sight);
    }

    this.clear(sample);
    this.passes(run, moment, sample, () => {
      if (!frame.ground) return;
      const eye = frame.camera.matrix;
      const radius = sight.reach?.all.radius ?? 1000;
      this.ground.set(
        frame.ground,
        [eye[12] as number, frame.ground.y, eye[14] as number],
        Math.max(sight.far * 2, radius * 40),
        {
          sky: {
            weight: (environment?.sky ?? 0) * frame.environment.intensity,
            tile: sky.tile,
            size: sky.size,
          },
          image: mirror?.texture ?? null,
          imageDepth: mirror?.target.depthTexture ?? null,
          near: sight.near,
          far: sight.far,
          focal: ((view.projection[5] as number) * height) / 2,
        },
      );
      three.render(this.floor, camera);
    });
    let seen = sample;
    if (frame.haze && frame.haze.density > 0) {
      seen = this.targets.get("haze", width, height, "plain");
      drawHaze(gpu, shared, frame.haze, view, sample, sight, frame.ground?.y, seen);
    }
    const share = { uTex: seen.texture, uWeight: 1 / count };
    if (!fill) {
      gpu.pass(ADD, share, run.accumulate, { blend: "add" });
      return;
    }
    gpu.pass(
      FILL,
      {
        ...share,
        uDepth: sample.target.depthTexture as Texture,
        uLens: [sight.near, sight.far, fill.focus, fill.scale],
        uFloorAt: frame.ground ? floorNearness(view, frame.ground.y) : [0, 0, 0],
        uReach: fill.reach,
        uTurn: (i * 0.7548776662) % 1,
      },
      run.accumulate,
      { blend: "add" },
    );
  }

  private look(view: LensView, range: { near: number; far: number }) {
    const { camera } = this;
    camera.matrixWorld.fromArray(view.world as number[]);
    camera.matrix.copy(camera.matrixWorld);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.projectionMatrix.fromArray(view.projection as number[]);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.near = range.near;
    camera.far = range.far;
    this.cameraWorld.copy(camera.matrixWorld);
    this.projection.copy(camera.projectionMatrix);
  }

  private clear(target: Target) {
    const { three } = this.gpu;
    three.setRenderTarget(target.target);
    three.setClearColor(new Color(0, 0, 0), 0);
    three.clear(true, true, false);
  }

  /** Lights of one render with their shadow maps. Returns the floor's patch of sky. */
  private light(run: Run, moment: Moment, i: number): { tile: number; size: number } {
    const { frame, sight, lights } = moment;
    const reach: Reach | null = sight.reach;
    const packed: PackedLight[] = lights.map(({ light, cube }, k) => {
      const at = sample2(i, STREAM.light + k);
      const source = shadowSource(light, at, disk(at));
      const views = light.shadow && reach ? shadowViews(light, source, reach, cube) : [];
      return { light, source, views };
    });
    const extra = [];
    const dome: V3 = sphere(sample2(i, STREAM.dome));
    const contact = run.contact && reach !== null;
    if (contact) extra.push(directionView(dome, reach));
    let size = 0;
    const floor = frame.ground;
    const skylit = floor !== undefined && floor.shadow > 0 && run.environment !== null;
    if (skylit && reach) {
      // The wider the patch of sky, the softer the shadow under things.
      const half = ((12 + 68 * floor.softness) * Math.PI) / 180;
      const [u, v] = sample2(i, STREAM.sky);
      const up = 1 - u * (1 - Math.cos(half));
      const side = Math.sqrt(1 - up * up);
      const turn = v * 2 * Math.PI;
      extra.push(directionView(unit([side * Math.cos(turn), up, side * Math.sin(turn)]), reach));
      size = Math.min(Math.tan(half) * this.shared.uSpread.value, 0.5);
    }
    this.cast(true);
    // Mostly see-through casters drop different pixels each render, so their maps cannot be kept.
    const dithered = this.objects.drawn.some((d) => d.looks.some((l) => l.surface !== "opaque"));
    const first = this.shadows.draw(this.gpu.three, this.scene, packed, extra, {
      tile: run.count <= 8 ? 1024 : 2048,
      max: this.gpu.limits.maxSize,
      content: `${moment.key}|${dithered ? i : ""}`,
    });
    this.cast(false);
    this.shared.uDome.value.set(...dome, contact ? first : -1);
    return { tile: skylit && reach ? first + (contact ? 1 : 0) : -1, size };
  }

  /** Swaps every mesh to what it is in a shadow map, and back. */
  private cast(depth: boolean) {
    for (const { mesh, looks, casts } of this.objects.drawn) {
      mesh.material = shown(looks, (l) => (depth ? l.depth : l.material));
      mesh.visible = depth ? casts : true;
    }
  }

  private only(surfaces: readonly Surface[], wanted: (d: Drawn) => boolean): boolean {
    let any = false;
    for (const drawn of this.objects.drawn) {
      const has = drawn.looks.some((l) => surfaces.includes(l.surface));
      drawn.mesh.visible = has && wanted(drawn);
      any ||= drawn.mesh.visible;
      for (const look of drawn.looks) look.material.visible = surfaces.includes(look.surface);
    }
    return any;
  }

  /** Solid things, then the floor, then what is seen through, the farthest first. */
  private passes(run: Run, moment: Moment, into: Target, floor: (() => void) | null) {
    const { gpu, scene, camera } = this;
    const { three } = gpu;
    const behind = this.targets.get("behind", into.width, into.height, "mipmaps");
    this.shared.uBehind.value = null;
    this.shared.uNearness.value = null;
    three.setRenderTarget(into.target);
    if (this.only(["opaque"], () => true)) three.render(scene, camera);
    floor?.();
    const see = this.objects.drawn.filter((d) => d.looks.some((l) => l.surface !== "opaque"));
    if (!see.length) return;
    const { depths } = moment.sight;
    const order = [...new Set(see.map((d) => d.solid))].sort(
      (a, b) => (depths.get(b) ?? 0) - (depths.get(a) ?? 0),
    );
    const { frame } = run.request;
    const bg = frame.background;
    const back = bg
      ? inverseNeutral([0, 1, 2].map((i) => toLinear(bg[i] as number)) as V3).map((v) => v * bg[3])
      : null;
    for (const solid of order) {
      const mine = (d: Drawn) => d.solid === solid;
      if (see.some((d) => mine(d) && d.looks.some((l) => l.surface === "glass"))) {
        gpu.pass(
          BEHIND,
          {
            uTex: into.texture,
            uBack: run.backdrop?.texture ?? null,
            uHasBack: run.backdrop ? 1 : 0,
            uColor: back && bg ? [...back, bg[3]] : [0, 0, 0, 0],
          },
          behind,
        );
        this.shared.uBehind.value = behind.texture;
        const nearness = this.targets.get("nearness", into.width, into.height, "plain");
        gpu.pass(
          NEARNESS,
          {
            uDepth: into.target.depthTexture as Texture,
            uRange: [moment.sight.near, moment.sight.far],
          },
          nearness,
        );
        this.shared.uNearness.value = nearness.texture;
        three.setRenderTarget(into.target);
      }
      if (this.only(["glass", "blend"], mine)) three.render(scene, camera);
    }
    for (const drawn of this.objects.drawn) {
      for (const look of drawn.looks) look.material.visible = true;
    }
  }

  endFrame() {
    if (!this.used) this.objects.clear();
    this.used = false;
    this.materials.endFrame();
    this.maps.endFrame();
    this.environments.endFrame();
    this.targets.endFrame();
    this.traces.endFrame();
    this.maker.endFrame();
  }

  /** After a lost context: forget every GPU object; they are made again when asked for. */
  reset() {
    this.objects.clear();
    this.materials.clear();
    this.maps.clear();
    this.environments.reset();
    this.shadows.dispose();
    this.targets.clear();
    this.traces.clear();
    this.ground.mesh.geometry.dispose();
    this.ground.mesh.material.dispose();
    this.maker.reset();
    this.prepared = false;
  }

  dispose() {
    this.reset();
    this.environments.dispose();
    this.maker.dispose();
  }
}

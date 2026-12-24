/** Projects that are compositions: flat films, scenes in 3D, and empty ones. */
import {
  type Composition,
  commit,
  createComposition,
  createId,
  createMaterial,
  type LayerOf,
  type MaterialLook,
  type Operation,
  type RuneDocument,
  type Scene,
  type SceneObject,
  type Vec3,
} from "@rune/document";
import { getEntry, LOOKS } from "@rune/patterns/catalog";
import { createFilm, type FilmSettings, filmDocument } from "@rune/patterns/film";
import { resolveTheme } from "@rune/patterns/theme";
import {
  addObject,
  type Content,
  makeObject,
  newSceneLayer,
  type ShapeKind,
} from "../../composition/scene/build.ts";
import { setupOf } from "../../workspaces/setup.ts";
import { BLANK, type BuildInput } from "./project-builder.ts";

type Colour = `#${string}`;

/** A scene under construction: every step is an operation, as if it were made by hand. */
class Set3d {
  doc: RuneDocument;
  readonly comp: Composition;
  readonly layerId: string;
  /** Width the content is measured by, as in `makeObject`. */
  readonly w: number;
  readonly first: string;

  constructor(doc: RuneDocument, content: Content) {
    this.doc = doc;
    this.comp = Object.values(doc.compositions ?? {})[0] as Composition;
    this.w = Math.min(this.comp.width, (this.comp.height * 16) / 9);
    const made = newSceneLayer(doc, this.comp, content);
    this.layerId = made.layerId;
    this.first = made.objectId;
    this.run(made.ops);
  }
  get layer() {
    return this.doc.compositions?.[this.comp.id]?.layers[this.layerId] as LayerOf<"scene">;
  }
  get scene() {
    return this.doc.scenes?.[this.layer.props.sceneId] as Scene;
  }
  run(ops: Operation[]) {
    const result = commit(this.doc, ops, { actor: "user", ids: createId });
    if (!result.ok) throw new Error(`Scene failed: ${result.error.message}`);
    this.doc = result.doc;
  }
  set(objectId: string, values: Record<string, unknown>) {
    const { sceneId } = this.layer.props;
    this.run(
      Object.entries(values).map(([path, value]) => ({
        type: "object.set",
        params: { sceneId, objectId, path, value },
      })) as Operation[],
    );
  }
  settings(set: Record<string, unknown>) {
    const { sceneId } = this.layer.props;
    this.run(
      Object.entries(set).map(([path, value]) => ({
        type: "scene.set",
        params: { sceneId, path, value },
      })) as Operation[],
    );
  }
  shape(
    shape: ShapeKind,
    name: string,
    size: Vec3,
    position: Vec3,
    look: MaterialLook,
    colour?: Colour,
  ): string {
    const made = makeObject(this.scene, { type: "shape", shape }, this.comp);
    const material = createMaterial(look, {
      name,
      ...(colour && { color: { v: colour } }),
    });
    const object = {
      ...made.object,
      name,
      size: { v: size },
      position: { v: position },
      material: material.id,
    } as SceneObject;
    this.run(addObject(this.layer, this.scene, object, [material]));
    return object.id;
  }
  /** The camera swings slowly round the middle. */
  swing(degrees: number) {
    const camera = this.scene.objects[this.layer.props.cameraId as string];
    if (camera?.type !== "camera") return;
    const [, y, z] = camera.position.v as Vec3;
    const at = (angle: number): Vec3 => {
      const a = (angle * Math.PI) / 180;
      return [Math.sin(a) * z, y, Math.cos(a) * z];
    };
    const tilt = (camera.rotation.v as Vec3)[0];
    const end = this.comp.duration;
    const steps = [-degrees, 0, degrees];
    const keys = <T>(value: (angle: number) => T) => ({
      v: value(0),
      keys: steps.map((angle, i) => ({ t: (end / 2) * i, v: value(angle) })),
    });
    this.set(camera.id, {
      position: keys(at),
      rotation: keys((angle): Vec3 => [tilt, angle, 0]),
    });
  }
}

const colour = (doc: RuneDocument, role: string): Colour =>
  (Object.values(doc.dna.color).find((c) => c.role === role)?.value ?? "#888888").slice(
    0,
    7,
  ) as Colour;

/** Turns once, evenly, so that it can run in a loop. */
const spin = (seconds: number, from: Vec3 = [0, 0, 0], turn = 360) => ({
  v: from,
  keys: [
    { t: 0, v: from },
    { t: seconds, v: [from[0], from[1] + turn, from[2]] },
  ],
});
/** Rises and sinks, back where it began at the end. */
const float = (seconds: number, at: Vec3, by: number) => ({
  v: at,
  keys: [0, 0.5, 1].map((k) => ({
    t: k * seconds,
    v: [at[0], at[1] + (k === 0.5 ? by : 0), at[2]],
    out: [0.45, 0],
    in: [0.55, 1],
  })),
});

function solidTitle(doc: RuneDocument): RuneDocument {
  const s = new Set3d(doc, { type: "text" });
  const text = s.scene.objects[s.first];
  if (text?.type !== "text") return s.doc;
  const gold = createMaterial("gold", { name: "Gold" });
  const { sceneId } = s.layer.props;
  s.run([{ type: "material.add", params: { sceneId, material: gold } }]);
  const size = Math.round(s.w * 0.2);
  s.set(s.first, {
    text: "AURUM",
    size: { v: size },
    "materials.front": gold.id,
    "materials.side": gold.id,
    "materials.bevel": gold.id,
  });
  s.settings({ "environment.source": { kind: "studio", preset: "contrast" } });
  s.swing(16);
  return s.doc;
}

function productStage(doc: RuneDocument): RuneDocument {
  const s = new Set3d(doc, { type: "shape", shape: "cylinder" });
  const w = s.w;
  const accent = colour(doc, "accent");
  const length = s.comp.duration;
  s.set(s.first, {
    name: "Plinth",
    size: { v: [w * 0.34, w * 0.07, w * 0.34] },
    position: { v: [0, -w * 0.16, 0] },
  });
  const top = -w * 0.125;
  const jar = s.shape("cylinder", "Jar", [w * 0.15, w * 0.13, w * 0.15], [0, 0, 0], "frosted");
  const lid = s.shape("cylinder", "Lid", [w * 0.156, w * 0.045, w * 0.156], [0, 0, 0], "gold");
  const label = s.shape(
    "box",
    "Label",
    [w * 0.09, w * 0.06, w * 0.004],
    [0, 0, 0],
    "paint",
    accent,
  );
  const ball = s.shape("sphere", "Pearl", [w * 0.05, w * 0.05, w * 0.05], [0, 0, 0], "chrome");
  s.set(jar, { position: { v: [0, top + w * 0.065, 0] } });
  s.set(lid, { position: { v: [0, top + w * 0.153, 0] } });
  s.set(label, {
    position: { v: [0, top + w * 0.065, w * 0.0765] },
    rotation: { v: [0, 0, 0] },
  });
  s.set(ball, { position: { v: [w * 0.12, top + w * 0.025, w * 0.06] } });
  s.settings({
    "ground.y": { v: -w * 0.195 },
    "environment.source": { kind: "studio", preset: "daylight" },
  });
  s.swing(length > 0 ? 24 : 0);
  return s.doc;
}

function floatingShapes(doc: RuneDocument): RuneDocument {
  const s = new Set3d(doc, { type: "shape", shape: "torus" });
  const w = s.w;
  const length = s.comp.duration;
  const chrome = createMaterial("chrome", { name: "Chrome" });
  const { sceneId } = s.layer.props;
  s.run([{ type: "material.add", params: { sceneId, material: chrome } }]);
  s.set(s.first, {
    name: "Ring",
    size: { v: [w * 0.27, w * 0.27, w * 0.07] },
    material: chrome.id,
    rotation: spin(length, [18, 24, 0]),
  });
  const accent = colour(doc, "accent");
  const pop = (doc.dna.color.pop?.value ?? accent).slice(0, 7) as Colour;
  const made: [ShapeKind, string, Vec3, Vec3, MaterialLook, Colour | undefined][] = [
    ["sphere", "Pearl", [0.09, 0.09, 0.09], [0, 0, 0], "paint", accent],
    ["box", "Cube", [0.1, 0.1, 0.1], [-0.27, 0.08, -0.04], "paint", pop],
    ["capsule", "Pill", [0.06, 0.15, 0.06], [0.27, -0.03, 0.03], "frosted", undefined],
    ["cone", "Cone", [0.1, 0.1, 0.1], [0.19, 0.15, -0.12], "copper", undefined],
    ["sphere", "Bubble", [0.12, 0.12, 0.12], [-0.17, -0.09, 0.09], "glass", undefined],
  ];
  made.forEach(([shape, name, size, at, look, paint], i) => {
    const scale = (v: Vec3) => v.map((n) => n * w) as Vec3;
    const id = s.shape(shape, name, scale(size), scale(at), look, paint);
    s.set(id, {
      position: float(length, scale(at), w * (i % 2 ? -0.03 : 0.03)),
      ...(shape !== "sphere" && { rotation: spin(length, [20, 30 * i, 12], i % 2 ? -360 : 360) }),
    });
  });
  s.settings({ "ground.y": { v: -w * 0.24 } });
  return s.doc;
}

const SOLID: Record<string, (doc: RuneDocument) => RuneDocument> = {
  "film-3d-title": solidTitle,
  "film-3d-product": productStage,
  "film-3d-shapes": floatingShapes,
};

export function buildFilm(
  input: BuildInput,
  size: { width: number; height: number },
): RuneDocument {
  const film = setupOf(input.workspace ?? "video").film ?? { fps: 30, seconds: 5 };
  const entry = input.templateId === BLANK ? undefined : getEntry(input.templateId);
  const fps = input.fps ?? film.fps;
  if (entry && !SOLID[entry.id]) return createFilm(entry.id, { ...input, ...size, fps });
  const settings: FilmSettings = {
    name: input.name,
    ...size,
    fps,
    seconds: entry?.seconds ?? input.seconds ?? film.seconds,
  };
  const theme = resolveTheme(entry?.look ?? LOOKS.neutral, input);
  const composition = createComposition({
    name: "Film",
    ...size,
    fps,
    duration: settings.seconds,
    ...(entry && { background: { token: "color.bg" } }),
  });
  const doc = filmDocument(theme, settings, [{ type: "composition.add", params: { composition } }]);
  const solid = entry && SOLID[entry.id];
  if (solid) return solid(doc);
  return input.workspace === "three-d" ? new Set3d(doc, { type: "shape", shape: "box" }).doc : doc;
}

/** Operations that give a project without a film its first one. */
export function firstFilm(
  doc: RuneDocument,
  workspace: string,
): { composition: Composition; ops: Operation[] } {
  const film = setupOf(workspace).film ?? { fps: 30, seconds: 5 };
  const board = Object.values(doc.pages).find((p) => p.artboard)?.artboard;
  // Films have even sides, and an artboard such as a banner makes no useful frame.
  const usable = board && Math.min(board.width, board.height) >= 480;
  const composition = createComposition({
    name: "Film",
    width: usable ? board.width - (board.width % 2) : 1920,
    height: usable ? board.height - (board.height % 2) : 1080,
    fps: film.fps,
    duration: film.seconds,
  });
  const ops: Operation[] = [{ type: "composition.add", params: { composition } }];
  if (workspace === "three-d") {
    ops.push(...newSceneLayer(doc, composition, { type: "shape", shape: "box" }).ops);
  }
  return { composition, ops };
}

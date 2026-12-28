import {
  createMaterial,
  createModifier,
  createSceneObject,
  type LayerOf,
  type Material,
  type Modifier,
  type Operation,
  type Scene,
  type SceneObject,
  type SceneObjectOf,
} from "@rune/document";
import { type Mesh, separate, shape } from "@rune/mesh";
import type { Renderer } from "@rune/render";
import { reportError } from "../../engine/errors.ts";
import { toSceneTime } from "../scene/bind.ts";
import { freeName } from "../scene/build.ts";
import type { Session } from "../session.ts";
import { meshAsset } from "./files.ts";

type SceneLayer = LayerOf<"scene">;
type Solid = Exclude<SceneObject, SceneObjectOf<"group" | "light" | "camera">>;

export const failed = (session: Session) => (error: unknown) =>
  session.view.getState().set({ notice: reportError(error, "store mesh").message });

/** What every solid has, whatever it is made of. */
function shell(o: Solid) {
  const { id, name, parentId, position, rotation, scale, hidden, locked } = o;
  const { copies, castShadow, receiveShadow, physics } = o;
  return {
    id,
    name,
    position,
    rotation,
    scale,
    ...(parentId && { parentId }),
    ...(hidden && { hidden }),
    ...(locked && { locked }),
    ...(copies && { copies }),
    ...(castShadow !== undefined && { castShadow }),
    ...(receiveShadow !== undefined && { receiveShadow }),
    ...(physics && { physics }),
  };
}

const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b]
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** The look a file gave a part, as a material of the scene. Its pictures stay behind. */
function lookOf(source: unknown, name: string): { material: Material; pictures: boolean } {
  const m = source as {
    name?: string;
    color?: { getRGB(target: object, space: string): { r: number; g: number; b: number } };
    metalness?: number;
    roughness?: number;
    map?: unknown;
    normalMap?: unknown;
    roughnessMap?: unknown;
  };
  const rgb = m.color?.getRGB({ r: 0, g: 0, b: 0 }, "srgb") ?? { r: 0.8, g: 0.8, b: 0.8 };
  return {
    material: createMaterial("plastic", {
      name: (m.name || name).slice(0, 120),
      color: { v: hex(rgb.r, rgb.g, rgb.b) },
      metalness: { v: m.metalness ?? 0 },
      roughness: { v: m.roughness ?? 0.5 },
    }),
    pictures: Boolean(m.map || m.normalMap || m.roughnessMap),
  };
}

/**
 * Turns an object into an editable mesh. With `apply` its modifiers become part of the mesh;
 * otherwise they stay on top of it. Null and a message when it cannot be done.
 */
export function toMesh(
  session: Session,
  renderer: Pick<Renderer, "meshOf">,
  frame: Parameters<Renderer["meshOf"]>[0],
  { layer, scene, object }: { layer: SceneLayer; scene: Scene; object: Solid },
  apply: boolean,
): string | null {
  const say = (notice: string) => {
    session.view.getState().set({ notice });
    return notice;
  };
  const list = object.modifiers ?? [];
  let mesh: Mesh;
  let materials: string[];
  let edgeAngle = 40;
  const made: Material[] = [];
  let notice = "";
  const t = toSceneTime(layer, session.view.getState().time);
  const bare = !apply || !list.length;
  // Rounding that went into the points would leave hundreds of faces where six are meant, so it
  // stays what it was: a number that can still be changed.
  // Only these two have edges that can be rounded.
  const edged = object.type === "shape" && (object.shape === "box" || object.shape === "cylinder");
  const radius = edged ? object.radius : undefined;
  let rounding: Modifier[] = [];
  if (bare && object.type === "shape") {
    // Even faces with four sides instead of what the drawing needs.
    mesh = shape(object.shape, frameSize(frame, object.id) ?? object.size.v, 32);
    materials = [object.material];
    if (radius?.v || radius?.keys)
      rounding = [createModifier("bevel", { width: radius, segments: 6 })];
  } else {
    const body = renderer.meshOf(frame, object.id, apply);
    if (!body) return say(`"${object.name}" is not loaded yet.`);
    ({ mesh, edgeAngle } = body);
    const names = Object.values(scene.materials).map((m) => m.name);
    materials = body.surfaces.map((s, i) => {
      const from =
        s.type === "own"
          ? lookOf(s.material, `Part ${i + 1}`)
          : s.color
            ? {
                material: {
                  ...createMaterial("plastic"),
                  ...structuredClone(scene.materials[s.material]),
                  id: createMaterial("plastic").id,
                  color: { v: hex(s.color[0], s.color[1], s.color[2]) },
                } as Material,
                pictures: false,
              }
            : null;
      if (!from) return (s as { material: string }).material;
      if (from.pictures) notice = "The pictures on the model were left out.";
      const material = { ...from.material, name: freeName(names, from.material.name) };
      names.push(material.name);
      made.push(material);
      return material.id;
    });
  }
  if (!mesh.faceCount) return say(`"${object.name}" has no faces.`);
  const asset = meshAsset(object.name, mesh, "drawn", failed(session));
  const kept = apply ? [] : [...rounding, ...list];
  const next = createSceneObject("mesh", {
    ...shell(object),
    assetId: asset.id,
    materials: materials.slice(0, 64),
    ...(edgeAngle !== 40 && { edgeAngle }),
    ...(kept.length && { modifiers: kept }),
  });
  const animated = (["size", "depth", "text", "animators"] as const).some(
    (key) => (object as unknown as Record<string, { keys?: unknown }>)[key]?.keys,
  );
  if (animated) notice = `The mesh is as "${object.name}" was at ${Math.round(t * 100) / 100} s.`;
  const error = session.run(
    [
      { type: "asset.add", params: { asset } },
      {
        type: "object.replace",
        params: {
          sceneId: layer.props.sceneId,
          object: { ...next, id: object.id },
          ...(made.length && { materials: made }),
        },
      },
    ],
    apply && list.length ? "Apply modifiers" : "Convert to mesh",
  );
  if (!error && notice) say(notice);
  return error;
}

function frameSize(frame: Parameters<Renderer["meshOf"]>[0], id: string) {
  const shown = frame.solids.find((s) => s.id === id)?.shape;
  const base = shown?.type === "modified" ? shown.base : shown;
  return base?.type === "shape" ? base.size : null;
}

/** The picked faces become an object of their own, in the same place. */
export function separateOps(
  session: Session,
  { layer, object }: { layer: SceneLayer; object: SceneObjectOf<"mesh"> },
  mesh: Mesh,
  faces: readonly number[],
  names: readonly string[],
): { rest: Mesh; ops: Operation[]; id: string } | null {
  const parts = separate(mesh, { mode: "face", ids: [...faces] });
  if (!parts) return null;
  const name = freeName(names, object.name);
  const asset = meshAsset(name, parts.taken, "drawn", failed(session));
  const { id: _id, name: _name, ...own } = object;
  const made = createSceneObject("mesh", { ...structuredClone(own), name, assetId: asset.id });
  return {
    rest: parts.rest,
    id: made.id,
    ops: [
      { type: "asset.add", params: { asset } },
      { type: "object.add", params: { sceneId: layer.props.sceneId, objects: [made] } },
    ],
  };
}

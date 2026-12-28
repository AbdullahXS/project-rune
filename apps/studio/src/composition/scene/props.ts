import type {
  Animated,
  Composition,
  Layer,
  LayerOf,
  Material,
  Modifier,
  Operation,
  Scene,
  SceneObject,
} from "@rune/document";
import { MODIFIER_NAMES } from "@rune/document";
import { ANIMATOR_PROPS, type Prop, type PropKind } from "../properties.ts";
import { fromSceneTime, sceneOf, toSceneTime } from "./bind.ts";

/**
 * Everything in a 3D scene that can be animated, as properties of the layer that shows it. Paths
 * are `object/<id>/position`, `material/<id>/roughness` and `scene/-/environment.intensity`. Keys
 * are given in composition time; `sceneOp` puts them back into the scene's own.
 */

const XYZ: [string, string, string] = ["X", "Y", "Z"];
const percent = { min: 0, max: 1, scale: 100, unit: "%" } as const;
const length = { min: 0, max: 1e5 } as const;

type Extra = Partial<
  Pick<Prop, "min" | "max" | "scale" | "unit" | "step" | "axes" | "fallback" | "locked">
>;
export type SceneTarget = "object" | "material" | "scene";

export const scenePath = (target: SceneTarget, id: string, path: string) =>
  `${target}/${id}/${path}`;

export function splitScenePath(
  path: string,
): { target: SceneTarget; id: string; path: string } | null {
  const [target, id, rest] = path.split("/");
  if (!id || !rest || (target !== "object" && target !== "material" && target !== "scene")) {
    return null;
  }
  return { target, id, path: rest };
}

const retime = (value: unknown, change: (t: number) => number): unknown => {
  const anim = value as Animated<unknown> | undefined;
  if (!anim || typeof anim !== "object" || !Array.isArray(anim.keys)) return value;
  return { ...anim, keys: anim.keys.map((k) => ({ ...k, t: change(k.t) })) };
};

/** One value of a scene, written through the layer that shows it. */
export function sceneOp(layer: LayerOf<"scene">, full: string, value: unknown): Operation | null {
  const at = splitScenePath(full);
  if (!at) return null;
  const stored = retime(value, (t) => toSceneTime(layer, t));
  const { sceneId } = layer.props;
  const params = { sceneId, path: at.path, ...(stored !== undefined && { value: stored }) };
  if (at.target === "scene") return { type: "scene.set", params };
  return at.target === "object"
    ? { type: "object.set", params: { ...params, objectId: at.id } }
    : { type: "material.set", params: { ...params, materialId: at.id } };
}

type Add = (path: string, label: string, kind: PropKind, anim: unknown, extra?: Extra) => void;

const degrees = { min: -36000, max: 36000, unit: "°" } as const;
function modifierValues(m: Modifier, add: Add) {
  const at = `modifiers.${m.id}`;
  const name = MODIFIER_NAMES[m.kind];
  switch (m.kind) {
    case "mirror":
      add(`${at}.at`, `${name} position`, "number", m.at);
      break;
    case "array":
      add(`${at}.offset`, `${name} step`, "vec3", m.offset, { axes: XYZ });
      add(`${at}.turn`, `${name} turn`, "vec3", m.turn, { axes: XYZ, unit: "°" });
      break;
    case "bevel":
      add(`${at}.width`, `${name} width`, "number", m.width, length);
      break;
    case "thickness":
      add(`${at}.amount`, name, "number", m.amount, length);
      break;
    case "bend":
    case "twist":
      add(`${at}.angle`, `${name} angle`, "number", m.angle, degrees);
      if (m.kind === "bend") {
        add(`${at}.direction`, `${name} direction`, "number", m.direction, degrees);
      }
      add(`${at}.from`, `${name} from`, "number", m.from, percent);
      add(`${at}.to`, `${name} to`, "number", m.to, percent);
      break;
  }
}

function objectValues(o: SceneObject, add: Add) {
  add("position", "Position", "position3", o.position, { axes: XYZ });
  add("rotation", "Rotation", "vec3", o.rotation, { axes: XYZ, unit: "°" });
  // Lights and cameras have no size to scale.
  if (o.type !== "light" && o.type !== "camera") {
    add("scale", "Scale", "vec3", o.scale, { axes: XYZ, scale: 100, unit: "%" });
  }
  switch (o.type) {
    case "text":
      add("size", "Font size", "number", o.size, { min: 1, max: 5000 });
      add("tracking", "Tracking", "number", o.tracking, { min: -1, max: 20, scale: 1000 });
      add("leading", "Line height", "number", o.leading, { min: 0.1, max: 10, step: 0.05 });
      break;
    case "shape":
      add("size", "Size", "vec3", o.size, { ...length, axes: ["W", "H", "D"] });
      if (o.shape === "box" || o.shape === "cylinder") {
        add("radius", "Roundness", "number", o.radius, { ...length, fallback: 0 });
      }
      break;
    case "plane":
      add("size", "Size", "vec2", o.size, { ...length, axes: ["W", "H"] });
      break;
    case "light":
      add("color", "Colour", "color", o.color);
      add("intensity", "Brightness", "number", o.intensity, { min: 0, max: 1e4, step: 0.1 });
      if (o.light === "area") {
        add("size", "Size", "vec2", o.size, { ...length, axes: ["W", "H"], fallback: [100, 100] });
      }
      if (o.light === "spot") {
        add("angle", "Cone", "number", o.angle, { min: 1, max: 179, unit: "°", fallback: 45 });
        add("softness", "Edge", "number", o.softness, { ...percent, fallback: 0.3 });
      }
      break;
    case "camera":
      add("lens", "Lens", "number", o.lens, { min: 8, max: 800, unit: "mm" });
      if (o.blur) {
        add("blur.fStop", "Aperture", "number", o.blur.fStop, { min: 0.5, max: 64, step: 0.1 });
        if (o.blur.focus.kind === "distance") {
          add("blur.focus.distance", "Focus", "number", o.blur.focus.distance, length);
        }
      }
      break;
  }
  if (o.type === "text" || o.type === "vector") {
    add("depth", "Depth", "number", o.depth, length);
    if (o.bevel) add("bevel.size", "Bevel", "number", o.bevel.size, length);
  }
  if ("copies" in o && o.copies) {
    const c = o.copies;
    if (c.kind === "grid") add("copies.gap", "Copy gap", "vec3", c.gap, { axes: XYZ });
    if (c.kind === "ring") add("copies.radius", "Ring radius", "number", c.radius, length);
    if (c.kind === "scatter") {
      add("copies.box", "Scatter box", "vec3", c.box, { ...length, axes: XYZ });
    }
  }
  if ("modifiers" in o) for (const m of o.modifiers ?? []) modifierValues(m, add);
  if (o.type !== "text") return;
  for (const a of o.animators ?? []) {
    const at = `animators.${a.id}`;
    const share = { scale: 100, unit: "%" };
    const s = a.selector;
    add(`${at}.selector.start`, `${a.name} Start`, "number", s.start, { ...share, min: 0, max: 1 });
    add(`${at}.selector.end`, `${a.name} End`, "number", s.end, { ...share, min: 0, max: 1 });
    add(`${at}.selector.offset`, `${a.name} Offset`, "number", s.offset, {
      ...share,
      min: -2,
      max: 2,
    });
    add(`${at}.selector.amount`, `${a.name} Amount`, "number", s.amount, {
      ...share,
      min: -1,
      max: 1,
    });
    for (const key of ["position", "rotation", "scale"] as const) {
      if (!a[key]) continue;
      const { scale, unit } = ANIMATOR_PROPS[key].extra as Extra;
      add(`${at}.${key}`, `${a.name} ${ANIMATOR_PROPS[key].label}`, "vec3", a[key], {
        axes: XYZ,
        ...(scale && { scale }),
        ...(unit && { unit }),
      });
    }
    if (a.opacity) add(`${at}.opacity`, `${a.name} Opacity`, "number", a.opacity, percent);
  }
}

function materialValues(m: Material, add: Add) {
  add("color", "Colour", "color", m.color);
  add("metalness", "Metal", "number", m.metalness, percent);
  add("roughness", "Roughness", "number", m.roughness, percent);
  add("clearcoat", "Coat", "number", m.clearcoat, { ...percent, fallback: 0 });
  add("clearcoatRoughness", "Coat roughness", "number", m.clearcoatRoughness, {
    ...percent,
    fallback: 0,
  });
  add("transmission", "Glass", "number", m.transmission, { ...percent, fallback: 0 });
  add("thickness", "Glass thickness", "number", m.thickness, { ...length, fallback: 0 });
  add("opacity", "Opacity", "number", m.opacity, { ...percent, fallback: 1 });
  if (m.emissive) {
    add("emissive.color", "Glow colour", "color", m.emissive.color);
    add("emissive.intensity", "Glow", "number", m.emissive.intensity, {
      min: 0,
      max: 1000,
      step: 0.1,
    });
  }
}

function settingValues(scene: Scene, add: Add) {
  const { environment: e, ground: g, haze: h } = scene;
  add("environment.intensity", "Brightness", "number", e.intensity, {
    min: 0,
    max: 100,
    scale: 100,
    unit: "%",
  });
  add("environment.rotation", "Rotation", "number", e.rotation, { unit: "°" });
  if (h) {
    add("haze.color", "Haze colour", "color", h.color);
    add("haze.density", "Haze", "number", h.density, percent);
    add("haze.beams", "Beams", "number", h.beams, { min: 0, max: 10, scale: 100, unit: "%" });
    add("haze.layer.y", "Haze height", "number", h.layer?.y);
    add("haze.layer.depth", "Haze depth", "number", h.layer?.depth, length);
  }
  if (!g) return;
  add("ground.y", "Floor height", "number", g.y);
  add("ground.shadow", "Floor shadow", "number", g.shadow, percent);
  add("ground.softness", "Floor softness", "number", g.softness, percent);
  add("ground.reflection", "Floor reflection", "number", g.reflection, percent);
}

/** All of a scene layer's own values: its objects, its materials, its light and floor. */
export function sceneProps(layer: Layer): Prop[] {
  const scene = sceneOf(layer);
  if (!scene || layer.type !== "scene") return [];
  const out: Prop[] = [];
  const into =
    (target: SceneTarget, id: string, group: string, locked?: boolean): Add =>
    (path, label, kind, value, extra = {}) => {
      const anim = retime(value, (t) => fromSceneTime(layer, t)) as Animated<unknown> | undefined;
      out.push({
        path: scenePath(target, id, path),
        label,
        kind,
        anim,
        group,
        fallback: anim?.v,
        ...(locked && { locked }),
        ...extra,
      });
    };
  for (const id of scene.objectOrder) {
    const o = scene.objects[id];
    if (o) objectValues(o, into("object", id, o.name, o.locked));
  }
  for (const m of Object.values(scene.materials)) {
    materialValues(m, into("material", m.id, m.name));
  }
  settingValues(scene, into("scene", "-", "Environment"));
  return out;
}

/** `layer.set`, or the scene's own operation when the path leads into the scene. */
export function sceneSetOp(
  comp: Pick<Composition, "id"> & Partial<Pick<Composition, "layers">>,
  layerId: string,
  path: string,
  value: unknown,
): Operation | null {
  if (!splitScenePath(path)) return null;
  const layer = comp.layers?.[layerId];
  if (layer?.type !== "scene") throw new Error("This layer shows no 3D scene.");
  return sceneOp(layer, path, value);
}

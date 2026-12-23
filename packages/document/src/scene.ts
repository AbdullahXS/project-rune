import { createId, type IdFactory } from "./ids.ts";
import type {
  Material,
  Scene,
  SceneObject,
  SceneObjectOf,
  SceneObjectType,
  Vec3,
} from "./schema/scene.ts";

/** Builders and look-ups for 3D scenes. They return data; operations store it. */

export function objectMaterials(o: SceneObject): string[] {
  switch (o.type) {
    case "text":
    case "vector":
      return [o.materials.front, o.materials.side, o.materials.bevel].filter(
        (id) => id !== undefined,
      );
    case "shape":
    case "plane":
      return [o.material];
    case "model":
      return Object.values(o.parts ?? {});
    default:
      return [];
  }
}

const textures = (scene: Pick<Scene, "materials">) =>
  Object.values(scene.materials).flatMap((m) =>
    Object.values(m.maps ?? {}).flatMap((t) => (t ? [t.source] : [])),
  );

/** Compositions shown on surfaces of the scene. */
export const sceneCompositions = (scene: Pick<Scene, "materials">): string[] =>
  textures(scene).flatMap((s) => (s.kind === "comp" ? [s.compId] : []));

/** Files the scene uses, once per use. Fonts are tokens and not in the list. */
export const sceneAssets = (scene: Scene): string[] => [
  ...textures(scene).flatMap((s) => (s.kind === "asset" ? [s.assetId] : [])),
  ...Object.values(scene.objects).flatMap((o) =>
    o.type === "vector" || o.type === "model" ? [o.assetId] : [],
  ),
  ...(scene.environment.source.kind === "asset" ? [scene.environment.source.assetId] : []),
];

type Look = Omit<Material, "id" | "name">;
/** Starting points; every value stays editable. */
export const MATERIAL_LOOKS = {
  plastic: {
    label: "Plastic",
    look: {
      color: { v: "#f2f2f4" },
      metalness: { v: 0 },
      roughness: { v: 0.35 },
      clearcoat: { v: 0.4 },
      clearcoatRoughness: { v: 0.15 },
    },
  },
  matte: {
    label: "Matte",
    look: { color: { v: "#e8e6e1" }, metalness: { v: 0 }, roughness: { v: 0.9 } },
  },
  chrome: {
    label: "Chrome",
    look: { color: { v: "#f4f6f8" }, metalness: { v: 1 }, roughness: { v: 0.04 } },
  },
  steel: {
    label: "Brushed steel",
    look: { color: { v: "#b9bec4" }, metalness: { v: 1 }, roughness: { v: 0.38 } },
  },
  gold: {
    label: "Gold",
    look: { color: { v: "#ffc65c" }, metalness: { v: 1 }, roughness: { v: 0.18 } },
  },
  copper: {
    label: "Copper",
    look: { color: { v: "#f29a78" }, metalness: { v: 1 }, roughness: { v: 0.24 } },
  },
  glass: {
    label: "Glass",
    look: {
      color: { v: "#ffffff" },
      metalness: { v: 0 },
      roughness: { v: 0.03 },
      transmission: { v: 1 },
      ior: 1.5,
      thickness: { v: 40 },
    },
  },
  frosted: {
    label: "Frosted glass",
    look: {
      color: { v: "#f4fbff" },
      metalness: { v: 0 },
      roughness: { v: 0.42 },
      transmission: { v: 1 },
      ior: 1.45,
      thickness: { v: 40 },
    },
  },
  paint: {
    label: "Car paint",
    look: {
      color: { v: "#c4122f" },
      metalness: { v: 0.35 },
      roughness: { v: 0.4 },
      clearcoat: { v: 1 },
      clearcoatRoughness: { v: 0.03 },
    },
  },
  light: {
    label: "Light",
    look: {
      color: { v: "#ffffff" },
      metalness: { v: 0 },
      roughness: { v: 0.5 },
      emissive: { color: { v: "#ffffff" }, intensity: { v: 6 } },
    },
  },
} as const satisfies Record<string, { label: string; look: Look }>;
export type MaterialLook = keyof typeof MATERIAL_LOOKS;

export function createMaterial(
  look: MaterialLook = "plastic",
  set: Partial<Omit<Material, "id">> = {},
  ids: IdFactory = createId,
): Material {
  const { label, look: values } = MATERIAL_LOOKS[look];
  return { id: ids("r"), name: label, ...(structuredClone(values) as Look), ...set };
}

/** An empty stage lit by soft studio light. */
export function createScene(
  set: Partial<Omit<Scene, "id" | "objects" | "objectOrder" | "materials">> = {},
  ids: IdFactory = createId,
): Scene {
  return {
    id: ids("s"),
    name: "3D scene",
    environment: {
      source: { kind: "studio", preset: "soft" },
      intensity: { v: 1 },
      rotation: { v: 0 },
    },
    background: null,
    ...set,
    objects: {},
    objectOrder: [],
    materials: {},
  };
}

const NAMES: Record<SceneObjectType, string> = {
  group: "Group",
  text: "Text",
  vector: "Logo",
  shape: "Shape",
  plane: "Plane",
  model: "Model",
  light: "Light",
  camera: "Camera",
};
const solid = { depth: { v: 60 }, bevel: { size: { v: 6 }, profile: "round", segments: 6 } };
const DEFAULTS: Record<SceneObjectType, object> = {
  group: {},
  text: {
    text: "Text",
    font: { token: "font.display" },
    weight: 700,
    size: { v: 300 },
    tracking: { v: 0 },
    leading: { v: 1.1 },
    align: "center",
    ...solid,
  },
  vector: { frontColor: "drawing", ...solid },
  shape: { shape: "box", size: { v: [300, 300, 300] }, radius: { v: 12 } },
  plane: { size: { v: [800, 800] } },
  model: { fit: 600 },
  light: {
    light: "area",
    color: { v: "#ffffff" },
    intensity: { v: 5 },
    size: { v: [600, 600] },
    castShadow: true,
  },
  camera: { lens: { v: 50 } },
};

/** Materials and assets have no default: give them in `set`. */
export function createSceneObject<T extends SceneObjectType>(
  type: T,
  set: Partial<Omit<SceneObjectOf<T>, "id" | "type">> = {},
  ids: IdFactory = createId,
): SceneObjectOf<T> {
  const zero: Vec3 = [0, 0, 0];
  return {
    id: ids("o"),
    type,
    name: NAMES[type],
    position: { v: zero },
    rotation: { v: zero },
    scale: { v: [1, 1, 1] },
    ...structuredClone(DEFAULTS[type]),
    ...set,
  } as unknown as SceneObjectOf<T>;
}

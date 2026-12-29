import { createId, type IdFactory } from "./ids.ts";
import type { ModifierKind, ModifierOf } from "./schema/mesh.ts";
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
    case "mesh":
      return o.materials;
    default:
      return [];
  }
}

/** Other bodies the modifiers of an object need. */
export const modifierObjects = (o: SceneObject): string[] =>
  ("modifiers" in o ? (o.modifiers ?? []) : []).flatMap((m) =>
    m.kind === "boolean" && m.objectId ? [m.objectId] : [],
  );
/** Objects that have a surface, so that they can be cut, joined and bent. */
export const isSolid = (o: SceneObject | undefined): boolean =>
  o !== undefined && o.type !== "group" && o.type !== "light" && o.type !== "camera";

/** What is wrong with the modifiers of one object, in words. */
export function modifierIssues(scene: Scene, o: SceneObject): string[] {
  if (!("modifiers" in o) || !o.modifiers?.length) return [];
  const out: string[] = [];
  if (new Set(o.modifiers.map((m) => m.id)).size !== o.modifiers.length) {
    out.push("Modifiers need their own ids");
  }
  for (const id of modifierObjects(o)) {
    const other = Object.hasOwn(scene.objects, id) ? scene.objects[id] : undefined;
    if (!isSolid(other)) out.push(`"${o.name}" is combined with something that is no body`);
  }
  // Followed to the end: a body cannot be cut by something that needs the cut body.
  const seen = new Set<string>();
  const queue = modifierObjects(o);
  for (const id of queue) {
    if (id === o.id) {
      out.push(`"${o.name}" cannot be combined with itself`);
      break;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const other = Object.hasOwn(scene.objects, id) ? scene.objects[id] : undefined;
    if (other) queue.push(...modifierObjects(other));
  }
  return out;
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
    o.type === "vector" || o.type === "model" || o.type === "mesh" ? [o.assetId] : [],
  ),
  ...(scene.environment.source.kind === "asset" ? [scene.environment.source.assetId] : []),
];

type Look = Omit<Material, "id" | "name">;
/** Starting points; every value stays editable. */
export const MATERIAL_LOOKS = {
  plastic: {
    group: "Plastic and paint",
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
    group: "Ceramic and rubber",
    label: "Matte",
    look: { color: { v: "#e8e6e1" }, metalness: { v: 0 }, roughness: { v: 0.9 } },
  },
  chrome: {
    group: "Metal",
    label: "Chrome",
    look: { color: { v: "#f4f6f8" }, metalness: { v: 1 }, roughness: { v: 0.04 } },
  },
  steel: {
    group: "Metal",
    label: "Brushed steel",
    look: { color: { v: "#b9bec4" }, metalness: { v: 1 }, roughness: { v: 0.38 } },
  },
  gold: {
    group: "Metal",
    label: "Gold",
    look: { color: { v: "#ffc65c" }, metalness: { v: 1 }, roughness: { v: 0.18 } },
  },
  copper: {
    group: "Metal",
    label: "Copper",
    look: { color: { v: "#f29a78" }, metalness: { v: 1 }, roughness: { v: 0.24 } },
  },
  glass: {
    group: "Glass and stone",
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
    group: "Glass and stone",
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
    group: "Plastic and paint",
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
    group: "Light",
    label: "Light",
    look: {
      color: { v: "#ffffff" },
      metalness: { v: 0 },
      roughness: { v: 0.5 },
      emissive: { color: { v: "#ffffff" }, intensity: { v: 6 } },
    },
  },
  silver: {
    group: "Metal",
    label: "Silver",
    look: { color: { v: "#fbf8f1" }, metalness: { v: 1 }, roughness: { v: 0.14 } },
  },
  aluminium: {
    group: "Metal",
    label: "Satin aluminium",
    look: { color: { v: "#d9dcdf" }, metalness: { v: 1 }, roughness: { v: 0.32 } },
  },
  satinGold: {
    group: "Metal",
    label: "Satin gold",
    look: { color: { v: "#e9bd6b" }, metalness: { v: 1 }, roughness: { v: 0.42 } },
  },
  roseGold: {
    group: "Metal",
    label: "Rose gold",
    look: { color: { v: "#eeb49e" }, metalness: { v: 1 }, roughness: { v: 0.2 } },
  },
  brass: {
    group: "Metal",
    label: "Brass",
    look: { color: { v: "#d9b65a" }, metalness: { v: 1 }, roughness: { v: 0.26 } },
  },
  bronze: {
    group: "Metal",
    label: "Bronze",
    look: { color: { v: "#9a6a3c" }, metalness: { v: 1 }, roughness: { v: 0.36 } },
  },
  gunmetal: {
    group: "Metal",
    label: "Gunmetal",
    look: { color: { v: "#5c636b" }, metalness: { v: 1 }, roughness: { v: 0.3 } },
  },
  blackSteel: {
    group: "Metal",
    label: "Black steel",
    look: { color: { v: "#26282b" }, metalness: { v: 1 }, roughness: { v: 0.34 } },
  },
  anodisedBlue: {
    group: "Metal",
    label: "Anodised blue",
    look: { color: { v: "#2f63c9" }, metalness: { v: 1 }, roughness: { v: 0.34 } },
  },
  greenGlass: {
    group: "Glass and stone",
    label: "Bottle green glass",
    look: {
      color: { v: "#5fa36b" },
      metalness: { v: 0 },
      roughness: { v: 0.03 },
      transmission: { v: 1 },
      ior: 1.5,
      thickness: { v: 60 },
    },
  },
  amberGlass: {
    group: "Glass and stone",
    label: "Amber glass",
    look: {
      color: { v: "#c9782a" },
      metalness: { v: 0 },
      roughness: { v: 0.03 },
      transmission: { v: 1 },
      ior: 1.5,
      thickness: { v: 60 },
    },
  },
  smokedGlass: {
    group: "Glass and stone",
    label: "Smoked glass",
    look: {
      color: { v: "#6d6a68" },
      metalness: { v: 0 },
      roughness: { v: 0.04 },
      transmission: { v: 1 },
      ior: 1.5,
      thickness: { v: 60 },
    },
  },
  blueGlass: {
    group: "Glass and stone",
    label: "Cobalt glass",
    look: {
      color: { v: "#3d63c7" },
      metalness: { v: 0 },
      roughness: { v: 0.03 },
      transmission: { v: 1 },
      ior: 1.5,
      thickness: { v: 60 },
    },
  },
  ice: {
    group: "Glass and stone",
    label: "Ice",
    look: {
      color: { v: "#e3f3fb" },
      metalness: { v: 0 },
      roughness: { v: 0.16 },
      transmission: { v: 1 },
      ior: 1.31,
      thickness: { v: 50 },
    },
  },
  crystal: {
    group: "Glass and stone",
    label: "Crystal",
    look: {
      color: { v: "#ffffff" },
      metalness: { v: 0 },
      roughness: { v: 0 },
      transmission: { v: 1 },
      ior: 2.2,
      thickness: { v: 30 },
    },
  },
  ruby: {
    group: "Glass and stone",
    label: "Ruby",
    look: {
      color: { v: "#c3123d" },
      metalness: { v: 0 },
      roughness: { v: 0.02 },
      transmission: { v: 1 },
      ior: 1.76,
      thickness: { v: 60 },
    },
  },
  emerald: {
    group: "Glass and stone",
    label: "Emerald",
    look: {
      color: { v: "#1b8f5a" },
      metalness: { v: 0 },
      roughness: { v: 0.03 },
      transmission: { v: 1 },
      ior: 1.58,
      thickness: { v: 60 },
    },
  },
  onyx: {
    group: "Glass and stone",
    label: "Onyx",
    look: {
      color: { v: "#0c0c0e" },
      metalness: { v: 0 },
      roughness: { v: 0.12 },
      clearcoat: { v: 1 },
      clearcoatRoughness: { v: 0.02 },
    },
  },
  blackGloss: {
    group: "Plastic and paint",
    label: "Black gloss",
    look: {
      color: { v: "#101113" },
      metalness: { v: 0 },
      roughness: { v: 0.2 },
      clearcoat: { v: 1 },
      clearcoatRoughness: { v: 0.03 },
    },
  },
  lacquer: {
    group: "Plastic and paint",
    label: "Red lacquer",
    look: {
      color: { v: "#8e1218" },
      metalness: { v: 0 },
      roughness: { v: 0.3 },
      clearcoat: { v: 1 },
      clearcoatRoughness: { v: 0.04 },
    },
  },
  racingGreen: {
    group: "Plastic and paint",
    label: "Racing green",
    look: {
      color: { v: "#0f3d2a" },
      metalness: { v: 0.3 },
      roughness: { v: 0.4 },
      clearcoat: { v: 1 },
      clearcoatRoughness: { v: 0.03 },
    },
  },
  midnight: {
    group: "Plastic and paint",
    label: "Midnight blue",
    look: {
      color: { v: "#14224a" },
      metalness: { v: 0.45 },
      roughness: { v: 0.38 },
      clearcoat: { v: 1 },
      clearcoatRoughness: { v: 0.03 },
    },
  },
  pearl: {
    group: "Plastic and paint",
    label: "Pearl white",
    look: {
      color: { v: "#f3efe9" },
      metalness: { v: 0.25 },
      roughness: { v: 0.32 },
      clearcoat: { v: 1 },
      clearcoatRoughness: { v: 0.08 },
    },
  },
  porcelain: {
    group: "Ceramic and rubber",
    label: "Porcelain",
    look: {
      color: { v: "#f7f5f0" },
      metalness: { v: 0 },
      roughness: { v: 0.28 },
      clearcoat: { v: 0.9 },
      clearcoatRoughness: { v: 0.06 },
    },
  },
  celadon: {
    group: "Ceramic and rubber",
    label: "Celadon glaze",
    look: {
      color: { v: "#a9c4b0" },
      metalness: { v: 0 },
      roughness: { v: 0.3 },
      clearcoat: { v: 0.9 },
      clearcoatRoughness: { v: 0.08 },
    },
  },
  terracotta: {
    group: "Ceramic and rubber",
    label: "Terracotta",
    look: { color: { v: "#b9623f" }, metalness: { v: 0 }, roughness: { v: 0.92 } },
  },
  plaster: {
    group: "Ceramic and rubber",
    label: "Plaster",
    look: { color: { v: "#f1eee7" }, metalness: { v: 0 }, roughness: { v: 1 } },
  },
  rubber: {
    group: "Ceramic and rubber",
    label: "Black rubber",
    look: { color: { v: "#1c1c1e" }, metalness: { v: 0 }, roughness: { v: 0.78 } },
  },
  warmLight: {
    group: "Light",
    label: "Warm light",
    look: {
      color: { v: "#ffe2b8" },
      metalness: { v: 0 },
      roughness: { v: 0.5 },
      emissive: { color: { v: "#ffb45e" }, intensity: { v: 5 } },
    },
  },
  neonPink: {
    group: "Light",
    label: "Neon pink",
    look: {
      color: { v: "#ff5fa8" },
      metalness: { v: 0 },
      roughness: { v: 0.5 },
      emissive: { color: { v: "#ff2f8e" }, intensity: { v: 5 } },
    },
  },
  neonBlue: {
    group: "Light",
    label: "Neon blue",
    look: {
      color: { v: "#5fb8ff" },
      metalness: { v: 0 },
      roughness: { v: 0.5 },
      emissive: { color: { v: "#1f8fff" }, intensity: { v: 5 } },
    },
  },
} as const satisfies Record<string, { group: string; label: string; look: Look }>;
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
  mesh: "Mesh",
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
  mesh: {},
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

export const MODIFIER_NAMES: Record<ModifierKind, string> = {
  mirror: "Mirror",
  array: "Array",
  subdivide: "Subdivide",
  bevel: "Bevel",
  boolean: "Boolean",
  thickness: "Thickness",
  smooth: "Smooth",
  bend: "Bend",
  twist: "Twist",
};
const MODIFIERS: { [K in ModifierKind]: Omit<ModifierOf<K>, "id" | "kind" | "off"> } = {
  mirror: { axis: "x", at: { v: 0 }, cut: true },
  array: { count: 3, offset: { v: [100, 0, 0] }, turn: { v: [0, 0, 0] }, join: false },
  subdivide: { levels: 2, smooth: true },
  bevel: { width: { v: 6 }, segments: 4, profile: 0.5, angle: 30 },
  boolean: { how: "subtract" },
  thickness: { amount: { v: 10 }, side: -1 },
  smooth: { strength: 0.5, repeat: 5 },
  bend: {
    axis: "x",
    angle: { v: 90 },
    direction: { v: 0 },
    from: { v: 0 },
    to: { v: 1 },
  },
  twist: { axis: "y", angle: { v: 90 }, from: { v: 0 }, to: { v: 1 } },
};
export function createModifier<K extends ModifierKind>(
  kind: K,
  set: Partial<Omit<ModifierOf<K>, "id" | "kind">> = {},
  ids: IdFactory = createId,
): ModifierOf<K> {
  return {
    id: ids("m"),
    kind,
    ...structuredClone(MODIFIERS[kind]),
    ...set,
  } as unknown as ModifierOf<K>;
}

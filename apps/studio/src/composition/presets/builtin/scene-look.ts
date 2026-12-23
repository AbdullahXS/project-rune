import {
  createMaterial,
  createSceneObject,
  type Material,
  type MaterialLook,
  type Operation,
  objectMaterials,
  type Scene,
  type SceneObject,
  type SceneObjectOf,
  type Vec3,
} from "@rune/document";
import { numberAt } from "@rune/motion";
import { toSceneTime } from "../../scene/bind.ts";
import { aimRotation, freeName } from "../../scene/build.ts";
import { idsOf } from "../context.ts";
import type { ScenePreset } from "../scene-types.ts";
import { hasSurface } from "./scene-motion.ts";

/** How a scene is lit, and what its objects are made of. */

const round = (v: number) => Math.round(v * 1000) / 1000 || 0;

// ── lighting ────────────────────────────────────────────────────────────────

interface Lamp {
  name: string;
  light: SceneObjectOf<"light">["light"];
  color?: string;
  intensity: number;
  /** Shares of the width that content is sized by. */
  at: Vec3;
  size?: [number, number];
  angle?: number;
  softness?: number;
  shadow?: boolean;
}
interface Lighting {
  environment: {
    preset: "soft" | "contrast" | "rim" | "daylight";
    intensity: number;
    turn?: number;
  };
  /** Left out: stays as it is. */
  background?: string;
  ground: { shadow: number; softness: number; reflection: number };
  lamps: Lamp[];
  haze?: { color: string; density: number; beams: number; forward?: number };
}

const lit =
  (l: Lighting): ScenePreset["build"] =>
  (t) => {
    const { scene } = t;
    const { sceneId } = t.layer.props;
    const frame = t.frame ?? t.comp;
    const w = Math.min(frame.width, (frame.height * 16) / 9);
    const set = (path: string, value: unknown): Operation => ({
      type: "scene.set",
      params: { sceneId, path, value: value as never },
    });
    // The new light replaces the old one, apart from what is locked.
    const lights = Object.values(scene.objects).filter((o) => o.type === "light" && !o.locked);
    const names = new Set(
      Object.values(scene.objects).flatMap((o) => (lights.includes(o) ? [] : [o.name])),
    );
    const objects = l.lamps.map((lamp) => {
      const at = lamp.at.map((v) => round(v * w)) as unknown as Vec3;
      const name = freeName(names, lamp.name);
      names.add(name);
      const made = createSceneObject(
        "light",
        {
          name,
          light: lamp.light,
          color: { v: lamp.color ?? "#ffffff" },
          intensity: { v: lamp.intensity },
          position: { v: at },
          rotation: { v: aimRotation(at) },
          castShadow: lamp.shadow ?? false,
        },
        idsOf(t),
      );
      delete made.size;
      delete made.angle;
      delete made.softness;
      if (lamp.size) made.size = { v: [round(lamp.size[0] * w), round(lamp.size[1] * w)] };
      if (lamp.light === "spot") {
        made.angle = { v: lamp.angle ?? 45 };
        made.softness = { v: lamp.softness ?? 0.5 };
      }
      return made;
    });
    const { shadow, softness, reflection } = l.ground;
    return [
      ...(lights.length
        ? [
            {
              type: "object.remove",
              params: { sceneId, objectIds: lights.map((o) => o.id) },
            } as Operation,
          ]
        : []),
      { type: "object.add", params: { sceneId, objects } },
      set("environment", {
        source: { kind: "studio", preset: l.environment.preset },
        intensity: { v: l.environment.intensity },
        rotation: { v: l.environment.turn ?? 0 },
      }),
      ...(l.background ? [set("background", l.background)] : []),
      ...(l.haze || scene.haze
        ? [
            {
              type: "scene.set",
              params: {
                sceneId,
                path: "haze",
                ...(l.haze && {
                  value: {
                    ...l.haze,
                    density: { v: l.haze.density },
                    beams: { v: l.haze.beams },
                    color: { v: l.haze.color },
                  },
                }),
              },
            } as Operation,
          ]
        : []),
      // Only a scene that has a floor keeps one, at the height it has.
      ...(scene.ground
        ? [
            set("ground", {
              ...scene.ground,
              shadow: { v: shadow },
              softness: { v: softness },
              reflection: { v: reflection },
            }),
          ]
        : []),
    ];
  };

const LIGHTING: ScenePreset[] = (
  [
    [
      "studio",
      "Studio",
      {
        environment: { preset: "soft", intensity: 1 },
        ground: { shadow: 0.5, softness: 0.6, reflection: 0.1 },
        lamps: [
          {
            name: "Key light",
            light: "area",
            intensity: 5,
            at: [-0.4, 0.45, 0.55],
            size: [0.35, 0.35],
            shadow: true,
          },
        ],
      },
    ],
    [
      "bright",
      "Bright",
      {
        environment: { preset: "soft", intensity: 1.35 },
        background: "#eceae6",
        ground: { shadow: 0.32, softness: 0.85, reflection: 0.06 },
        lamps: [
          {
            name: "Key light",
            light: "area",
            intensity: 4,
            at: [0.35, 0.7, 0.5],
            size: [0.7, 0.5],
            shadow: true,
          },
        ],
      },
    ],
    [
      "contrast",
      "One side",
      {
        environment: { preset: "contrast", intensity: 0.45 },
        background: "#101114",
        ground: { shadow: 0.7, softness: 0.4, reflection: 0.18 },
        lamps: [
          {
            name: "Key light",
            light: "area",
            intensity: 9,
            at: [-0.75, 0.3, 0.3],
            size: [0.3, 0.6],
            shadow: true,
          },
          {
            name: "Edge light",
            light: "area",
            intensity: 5,
            at: [0.6, 0.35, -0.5],
            size: [0.12, 0.6],
          },
        ],
      },
    ],
    [
      "edge",
      "Edge light",
      {
        environment: { preset: "rim", intensity: 0.7 },
        background: "#050507",
        ground: { shadow: 0.6, softness: 0.5, reflection: 0.35 },
        lamps: [
          {
            name: "Left edge",
            light: "area",
            intensity: 12,
            at: [-0.65, 0.25, -0.45],
            size: [0.12, 0.7],
          },
          {
            name: "Right edge",
            light: "area",
            intensity: 12,
            at: [0.65, 0.25, -0.45],
            size: [0.12, 0.7],
          },
          {
            name: "Fill light",
            light: "area",
            intensity: 1.2,
            at: [0, 0.5, 0.8],
            size: [0.8, 0.4],
            shadow: true,
          },
        ],
      },
    ],
    [
      "sunset",
      "Low sun",
      {
        environment: { preset: "daylight", intensity: 0.35, turn: 200 },
        background: "#2b1a24",
        ground: { shadow: 0.65, softness: 0.25, reflection: 0.12 },
        lamps: [
          {
            name: "Sun",
            light: "sun",
            color: "#ffb070",
            intensity: 3.4,
            at: [-0.8, 0.26, 0.5],
            shadow: true,
          },
          {
            name: "Sky light",
            light: "area",
            color: "#8fa4ff",
            intensity: 3,
            at: [0.7, 0.4, 0.2],
            size: [0.5, 0.6],
          },
        ],
      },
    ],
    [
      "daylight",
      "Daylight",
      {
        environment: { preset: "daylight", intensity: 1 },
        ground: { shadow: 0.6, softness: 0.2, reflection: 0.04 },
        lamps: [
          {
            name: "Sun",
            light: "sun",
            color: "#fff3df",
            intensity: 2.4,
            at: [0.45, 0.8, 0.55],
            shadow: true,
          },
        ],
      },
    ],
    [
      "neon",
      "Two colours",
      {
        environment: { preset: "rim", intensity: 0.3 },
        background: "#07060c",
        ground: { shadow: 0.55, softness: 0.5, reflection: 0.45 },
        lamps: [
          {
            name: "Magenta light",
            light: "area",
            color: "#ff2d87",
            intensity: 13,
            at: [-0.6, 0.15, 0.25],
            size: [0.14, 0.7],
          },
          {
            name: "Cyan light",
            light: "area",
            color: "#19c8ff",
            intensity: 13,
            at: [0.6, 0.2, 0.15],
            size: [0.14, 0.7],
          },
          {
            name: "Top light",
            light: "area",
            intensity: 1.6,
            at: [0, 0.7, 0.35],
            size: [0.6, 0.2],
            shadow: true,
          },
        ],
      },
    ],
    [
      "beams",
      "Beams in haze",
      {
        environment: { preset: "rim", intensity: 0.25 },
        background: "#04060a",
        haze: { color: "#05070d", density: 0.35, beams: 2.2, forward: 0.45 },
        ground: { shadow: 0.6, softness: 0.4, reflection: 0.3 },
        lamps: [
          {
            name: "Back beam left",
            light: "spot",
            color: "#9fc4ff",
            intensity: 26,
            at: [-0.5, 0.55, -0.6],
            angle: 26,
            softness: 0.35,
            shadow: true,
          },
          {
            name: "Back beam right",
            light: "spot",
            color: "#ffd2a1",
            intensity: 26,
            at: [0.5, 0.55, -0.6],
            angle: 26,
            softness: 0.35,
            shadow: true,
          },
          {
            name: "Front light",
            light: "area",
            intensity: 2.4,
            at: [-0.3, 0.35, 0.8],
            size: [0.5, 0.4],
          },
        ],
      },
    ],
  ] as [string, string, Lighting][]
).map(([id, name, l]) => ({
  id: `3d-set-${id}`,
  name,
  kind: "scene-set",
  duration: 3,
  build: lit(l),
}));

/** A round base with its top where the floor was. */
const podium: ScenePreset = {
  id: "3d-set-podium",
  name: "On a podium",
  kind: "scene-set",
  duration: 3,
  build(t) {
    const { scene } = t;
    const { sceneId } = t.layer.props;
    if (!scene.ground) return "Turn the floor on first";
    const frame = t.frame ?? t.comp;
    const w = Math.min(frame.width, (frame.height * 16) / 9);
    const top = numberAt(scene.ground.y, toSceneTime(t.layer, t.time));
    const height = round(w * 0.05);
    const material = createMaterial(
      "matte",
      { name: freeName(names(scene.materials), "Podium") },
      idsOf(t),
    );
    const object = createSceneObject(
      "shape",
      {
        name: freeName(names(scene.objects), "Podium"),
        shape: "cylinder",
        size: { v: [round(w * 0.62), height, round(w * 0.62)] },
        radius: { v: round(w * 0.004) },
        position: { v: [0, round(top - height / 2), 0] },
        material: material.id,
      },
      idsOf(t),
    );
    return [
      { type: "object.add", params: { sceneId, objects: [object], materials: [material] } },
      {
        type: "scene.set",
        params: { sceneId, path: "ground.y", value: { v: round(top - height) } },
      },
    ];
  },
};

const names = (all: Record<string, { name: string }>) => Object.values(all).map((o) => o.name);

// ── materials ───────────────────────────────────────────────────────────────

type Face = "front" | "side" | "bevel";
type Made = [look: MaterialLook, set?: Partial<Omit<Material, "id" | "name">>];
/** `front` alone goes for every face. */
type Finish = { front: Made; side?: Made; bevel?: Made };

const FACE_NAMES: Record<Face, string> = { front: "front", side: "side", bevel: "edge" };

/** New materials for the picked objects, or for all; the ones nobody uses any more go. */
const finished =
  (label: string, finish: Finish): ScenePreset["build"] =>
  (t) => {
    const { scene } = t;
    const { sceneId } = t.layer.props;
    const able = (o: SceneObject) =>
      (o.type === "text" || o.type === "vector" || o.type === "shape" || o.type === "plane") &&
      !o.locked;
    const all = Object.values(scene.objects).filter(hasSurface);
    const picked = all.filter((o) => t.objects?.includes(o.id));
    const list = (picked.length ? picked : all).filter(able);
    if (!list.length) return "There is no object for it";

    const taken = new Set(names(scene.materials));
    const made: Partial<Record<Face, Material>> = {};
    const ids = idsOf(t);
    for (const face of ["front", "side", "bevel"] as const) {
      const recipe = finish[face];
      if (!recipe) continue;
      const own = finish.side || finish.bevel ? `${label} ${FACE_NAMES[face]}` : label;
      const name = freeName(taken, own);
      taken.add(name);
      made[face] = createMaterial(recipe[0], { ...structuredClone(recipe[1] ?? {}), name }, ids);
    }
    const front = made.front as Material;
    // Shapes and planes have one face only.
    const faced = list.some((o) => o.type === "text" || o.type === "vector");
    const materials = faced ? Object.values(made) : [front];

    const set = (objectId: string, path: string, value: unknown): Operation => ({
      type: "object.set",
      params: { sceneId, objectId, path, value: value as never },
    });
    const ops: Operation[] = materials.map((material) => ({
      type: "material.add",
      params: { sceneId, material },
    }));
    for (const o of list) {
      if (o.type === "text" || o.type === "vector") {
        ops.push(
          set(o.id, "materials", {
            front: front.id,
            ...(made.side && { side: made.side.id }),
            ...(made.bevel && { bevel: made.bevel.id }),
          }),
        );
        // A drawing's own colours would hide the new front.
        if (o.type === "vector") ops.push(set(o.id, "frontColor", "material"));
      } else ops.push(set(o.id, "material", front.id));
    }
    return [...ops, ...unusedAfter(scene, list, sceneId)];
  };

function unusedAfter(scene: Scene, changed: SceneObject[], sceneId: string): Operation[] {
  const before = new Set(changed.flatMap(objectMaterials));
  const others = Object.values(scene.objects).filter((o) => !changed.includes(o));
  for (const id of others.flatMap(objectMaterials)) before.delete(id);
  return [...before].map((materialId) => ({
    type: "material.remove",
    params: { sceneId, materialId },
  }));
}

const FINISHES: ScenePreset[] = (
  [
    [
      "gold",
      "Polished gold",
      {
        front: ["gold", { roughness: { v: 0.12 } }],
        side: ["gold", { roughness: { v: 0.3 } }],
        bevel: ["gold", { roughness: { v: 0.05 } }],
      },
    ],
    ["chrome", "Chrome", { front: ["chrome"] }],
    [
      "black-gold",
      "Black and gold",
      {
        front: [
          "plastic",
          {
            color: { v: "#0b0b0d" },
            roughness: { v: 0.22 },
            clearcoat: { v: 1 },
            clearcoatRoughness: { v: 0.04 },
          },
        ],
        side: ["gold", { roughness: { v: 0.26 } }],
        bevel: ["gold", { roughness: { v: 0.08 } }],
      },
    ],
    [
      "steel",
      "Brushed steel",
      { front: ["steel"], side: ["steel", { roughness: { v: 0.5 } }], bevel: ["chrome"] },
    ],
    ["glass", "Clear glass", { front: ["glass"] }],
    ["frosted", "Frosted glass", { front: ["frosted"] }],
    [
      "ceramic",
      "Ceramic",
      {
        front: [
          "plastic",
          {
            color: { v: "#f6f3ee" },
            roughness: { v: 0.5 },
            clearcoat: { v: 1 },
            clearcoatRoughness: { v: 0.08 },
          },
        ],
      },
    ],
    [
      "rubber",
      "Soft touch",
      { front: ["matte", { color: { v: "#1b1c20" }, roughness: { v: 0.72 } }] },
    ],
    ["paint", "Car paint", { front: ["paint"] }],
    [
      "glow",
      "Glowing edge",
      {
        front: ["plastic", { color: { v: "#0c0d12" }, roughness: { v: 0.3 } }],
        side: ["plastic", { color: { v: "#0c0d12" }, roughness: { v: 0.4 } }],
        bevel: ["light", { emissive: { color: { v: "#59d7ff" }, intensity: { v: 5 } } }],
      },
    ],
  ] as [string, string, Finish][]
).map(([id, name, finish]) => ({
  id: `3d-finish-${id}`,
  name,
  kind: "scene-finish",
  duration: 3,
  build: finished(name, finish),
}));

export const SCENE_LOOKS: readonly ScenePreset[] = [...LIGHTING, podium, ...FINISHES];

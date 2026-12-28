/**
 * The folded box as a 3D scene of the project's own kind: groups that turn around the creases,
 * boxes of board, and the artwork of each face on the outside.
 */
import { boundsOf, type Dieline, flat, joints, type Panel, placeOf, turnAt } from "@rune/dielines";
import {
  type Composition,
  createComposition,
  createId,
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  type IdFactory,
  type Scene,
  type SceneObject,
  type Vec3,
  type VectorAsset,
} from "@rune/document";
import { naturalDistance } from "@rune/motion";

export interface FaceArt {
  /** Picture of the face as large as the panel, without its bleed. */
  picture: string;
  /** Black and white, for faces that are not rectangles. */
  mask?: string;
}
export interface Look {
  board: string;
  /** Degrees around the box, and from above. */
  turn: number;
  lift: number;
  /** 0 flat, 1 closed. */
  share: number;
}
export const START: Look = { board: "#f4f1ea", turn: -32, lift: 18, share: 1 };

/** Trays and mailers lie on their bottom; everything else stands as it is drawn. */
const lies = (d: Dieline) => d.net.panels[0]?.id === "base";
const isRect = (p: Panel) => p.outline.length === 4 && p.outline.every((c) => !c[2]);

/** Outer box of the folded shape in millimetres, around the flat place of the first panel. */
export function spaceOf(d: Dieline, share: number): { min: Vec3; max: Vec3 } {
  const roll = d.net.panels.find((p) => p.roll);
  if (roll?.roll) {
    const { height } = boundsOf(roll.outline);
    const r = roll.roll;
    return { min: [-r, -height / 2, -r], max: [r, height / 2, r] };
  }
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const panel of d.net.panels) {
    for (const corner of flat(panel.outline)) {
      const p = placeOf(d, panel.id, corner, share);
      for (const k of [0, 1, 2] as const) {
        min[k] = Math.min(min[k], p[k]);
        max[k] = Math.max(max[k], p[k]);
      }
    }
  }
  return { min, max };
}

/** Outline of one panel in its own box, for boards that are not rectangles. */
export function panelAsset(d: Dieline, panel: Panel, ids: IdFactory): VectorAsset {
  const { x, y, width, height } = boundsOf(panel.outline);
  const ring = (c: Panel["outline"]) =>
    `M${flat(c)
      .map(([u, v]) => `${(u - x).toFixed(3)} ${(v - y).toFixed(3)}`)
      .join("L")}Z`;
  const id = ids("v");
  return {
    id: ids("a"),
    kind: "vector",
    name: `${d.kind.label} ${panel.name}`,
    viewBox: [0, 0, width, height],
    nodes: {
      [id]: {
        id,
        type: "path",
        d: [panel.outline, ...(panel.holes ?? [])].map(ring).join(""),
        fill: "#ffffff",
        fillRule: "evenodd",
      },
    },
    rootIds: [id],
    origin: "generated",
  };
}

export interface Built {
  composition: Composition;
  scene: Scene;
  /** Drawings the scene needs beside the pictures. */
  assets: VectorAsset[];
}

/** `film`: seconds it takes the box to fold itself, as keyframes that can be edited. */
export function buildScene(
  d: Dieline,
  art: ReadonlyMap<string, FaceArt>,
  look: Look,
  view: { width: number; height: number; film?: number },
  ids: IdFactory = createId,
): Built {
  const { film } = view;
  const scene = createScene({ name: d.kind.label, background: null }, ids);
  const add = (o: SceneObject) => {
    scene.objects[o.id] = o;
    scene.objectOrder.push(o.id);
    return o.id;
  };
  const assets: VectorAsset[] = [];
  const paper = createMaterial("matte", { name: "Board", color: { v: look.board } }, ids);
  scene.materials[paper.id] = paper;
  const printed = (name: string, of: FaceArt) => {
    const made = createMaterial(
      "matte",
      {
        name,
        color: { v: "#ffffff" },
        roughness: { v: 0.55 },
        maps: {
          color: { source: { kind: "asset", assetId: of.picture } },
          ...(of.mask && { opacity: { source: { kind: "asset" as const, assetId: of.mask } } }),
        },
      },
      ids,
    );
    scene.materials[made.id] = made;
    return made.id;
  };

  // The size on screen is chosen so that every moment of the film fits.
  const spaces = (film ? [0, 0.5, 1] : [look.share]).map((s) => spaceOf(d, s));
  const size = Math.max(
    ...spaces.map(({ min, max }) => Math.hypot(...max.map((v, i) => v - (min[i] as number)))),
  );
  const k = (Math.min(view.width, view.height) * 0.86) / Math.max(size, 1);
  const { min, max } = spaces.at(-1) as (typeof spaces)[number];
  const middle: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const scaled = (v: readonly [number, number, number], by = k): Vec3 => [
    v[0] * by,
    v[1] * by,
    v[2] * by,
  ];
  type GroupSet = Partial<Pick<SceneObject, "position" | "rotation">>;
  const group = (name: string, parentId: string | undefined, set: GroupSet) =>
    add(createSceneObject("group", { name, ...(parentId && { parentId }), ...set }, ids));
  const turned = group(d.kind.label, undefined, { rotation: { v: [0, look.turn, 0] } });
  const upright = group("Standing", turned, {
    rotation: { v: lies(d) ? [90, 180, 0] : [0, 0, 0] },
  });
  const centred = group("Centre", upright, { position: { v: scaled(middle, -k) } });

  const rolled = d.net.panels.find((p) => p.roll);
  if (rolled?.roll) {
    const { height } = boundsOf(rolled.outline);
    const of = art.get(rolled.id);
    const across = rolled.roll * 2 * k;
    const tube = (name: string, material: string, w: number, h: number, y: number) =>
      add(
        createSceneObject(
          "shape",
          {
            name,
            parentId: centred,
            shape: "cylinder",
            size: { v: [w, h, w] },
            radius: { v: 0 },
            // The middle of the label looks at the viewer.
            rotation: { v: [0, 180, 0] },
            position: { v: [0, y, 0] },
            material,
          },
          ids,
        ),
      );
    tube(rolled.name, of ? printed(rolled.name, of) : paper.id, across, height * k, 0);
    // Can ends, so that the artwork is not repeated on them.
    const metal = createMaterial("steel", {}, ids);
    scene.materials[metal.id] = metal;
    const rim = Math.max(1, height * k * 0.03);
    for (const end of [1, -1]) {
      tube(end > 0 ? "Top" : "Foot", metal.id, across * 0.985, rim, end * (height * k + rim) * 0.5);
    }
  } else {
    const turning = new Map<string, string>();
    const thick = Math.max(d.board, 0.15) * k;
    const stages = Math.max(...d.net.panels.map((p) => p.stage)) + 1;
    for (const joint of joints(d)) {
      const { panel } = joint;
      const angle = (share: number): Vec3 => {
        const a = turnAt(d, joint, share);
        return joint.axis === "x" ? [a, 0, 0] : [0, a, 0];
      };
      const rotation: SceneObject["rotation"] = { v: angle(film ? 1 : look.share) };
      if (film && joint.full) {
        // Each stage takes its part of the film.
        rotation.keys = [
          { t: (panel.stage / stages) * film, v: angle(0), out: [0.4, 0] },
          { t: ((panel.stage + 1) / stages) * film, v: angle(1), in: [0.6, 1] },
        ];
      }
      const parent = panel.parent ? turning.get(panel.parent) : centred;
      const hinge = group(panel.name, parent, {
        position: { v: scaled(joint.position) },
        rotation,
      });
      turning.set(panel.id, hinge);
      const box = boundsOf(panel.outline);
      const at = (z: number): Vec3 => [
        (box.x + box.width / 2 - joint.origin[0]) * k,
        (joint.origin[1] - box.y - box.height / 2) * k,
        z,
      ];
      if (isRect(panel) && !panel.holes) {
        add(
          createSceneObject(
            "shape",
            {
              name: "Board",
              parentId: hinge,
              shape: "box",
              size: { v: [box.width * k, box.height * k, thick] },
              radius: { v: 0 },
              position: { v: at(0) },
              material: paper.id,
            },
            ids,
          ),
        );
      } else {
        const asset = panelAsset(d, panel, ids);
        assets.push(asset);
        const board = createSceneObject(
          "vector",
          {
            name: "Board",
            parentId: hinge,
            assetId: asset.id,
            frontColor: "material",
            // Depth is measured in the drawing, and grows with it.
            depth: { v: thick / k },
            scale: { v: [k, k, k] },
            position: { v: at(0) },
            materials: { front: paper.id },
          },
          ids,
        );
        delete board.bevel;
        add(board);
      }
      const of = art.get(panel.id);
      if (of) {
        add(
          createSceneObject(
            "plane",
            {
              name: "Artwork",
              parentId: hinge,
              size: { v: [box.width * k, box.height * k] },
              // A little in front, or the board would show through.
              position: { v: at(thick / 2 + Math.max(0.4, thick * 0.02)) },
              material: printed(panel.name, of),
            },
            ids,
          ),
        );
      }
    }
  }

  const distance = naturalDistance(view.width);
  const a = (look.lift * Math.PI) / 180;
  add(
    createSceneObject(
      "camera",
      {
        position: { v: [0, Math.sin(a) * distance, Math.cos(a) * distance] },
        rotation: { v: [-look.lift, 0, 0] },
      },
      ids,
    ),
  );
  const sun = createSceneObject(
    "light",
    {
      name: "Sun",
      light: "sun",
      intensity: { v: 1.6 },
      position: { v: [-distance * 0.4, distance * 0.7, distance * 0.5] },
      rotation: { v: [-48, -39, 0] },
      castShadow: true,
    },
    ids,
  );
  delete sun.size;
  add(sun);
  const half = lies(d) ? (max[2] - min[2]) / 2 : (max[1] - min[1]) / 2;
  if (look.share === 1 && !film) {
    scene.ground = {
      y: { v: -half * k - (rolled ? k : 0) },
      shadow: { v: 0.35 },
      softness: { v: 0.5 },
      reflection: { v: 0 },
    };
  }
  const composition = createComposition({
    ids,
    name: `${d.kind.label} in 3D`,
    width: view.width,
    height: view.height,
    duration: film ? film + 1.5 : 5,
    background: "#e9eaec",
  });
  const layer = createLayer(composition, "scene", {
    ids,
    name: d.kind.label,
    props: { sceneId: scene.id, width: view.width, height: view.height, offset: 0, speed: 1 },
  });
  composition.layers[layer.id] = layer;
  composition.layerOrder.push(layer.id);
  return { composition, scene, assets };
}

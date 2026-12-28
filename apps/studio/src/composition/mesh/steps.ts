import type { Vec2, Vec3 } from "@rune/document";
import {
  bevel,
  bridge,
  convert,
  type Edited,
  everything,
  extrude,
  facesOf,
  fill,
  flip,
  followers,
  inflate,
  inset,
  layoutPieces,
  loopCut,
  type M4,
  type Mesh,
  MeshError,
  mark,
  merge,
  mergeNear,
  middleOf,
  movePieces,
  type Picked,
  paint,
  remove,
  shade,
  subdivide,
  transform,
} from "@rune/mesh";
import { placeMatrix } from "@rune/motion";

/**
 * One edit of a mesh with its numbers. A drag and an exact value both make such a step; it always
 * starts from the mesh as it was before, so changing a number later is the same as having dragged
 * to it.
 */
export type Step =
  | { kind: "move"; by: Vec3; reach: number }
  | { kind: "turn"; by: Vec3; reach: number }
  | { kind: "scale"; by: Vec3; reach: number }
  | { kind: "inflate"; distance: number; reach: number }
  | { kind: "extrude"; distance: number; way: "together" | "outwards" | "single" }
  | { kind: "inset"; amount: number; depth: number; single: boolean }
  | { kind: "bevel"; width: number; segments: number; profile: number }
  | { kind: "loop"; edge: number; count: number; slide: number }
  | { kind: "bridge"; segments: number; twist: number }
  | { kind: "weld"; within: number }
  | { kind: "merge" }
  | { kind: "fill" }
  | { kind: "subdivide" }
  | { kind: "delete" }
  | { kind: "dissolve" }
  | { kind: "flip" }
  | { kind: "mark"; mark: "seam" | "sharp"; on: boolean }
  | { kind: "shade"; smooth: boolean }
  | { kind: "paint"; material: number }
  | { kind: "layout"; by: Vec2; turn: number; scale: number };
export type StepKind = Step["kind"];
export type StepOf<K extends StepKind> = Extract<Step, { kind: K }>;

/** Undo entries and headings. */
export const STEP_NAMES: Record<StepKind, string> = {
  move: "Move",
  turn: "Rotate",
  scale: "Scale",
  inflate: "Push out",
  extrude: "Extrude",
  inset: "Inset",
  bevel: "Bevel",
  loop: "Loop cut",
  bridge: "Bridge",
  weld: "Merge near points",
  merge: "Merge",
  fill: "Fill",
  subdivide: "Subdivide",
  delete: "Delete",
  dissolve: "Dissolve",
  flip: "Turn faces over",
  mark: "Mark edges",
  shade: "Shading",
  paint: "Material",
  layout: "Move on texture",
};

const around = (m: M4, [x, y, z]: Vec3): M4 => {
  const out = Array.from(m);
  for (let r = 0; r < 3; r++)
    out[12 + r]! += [x, y, z][r]! - (m[r]! * x + m[4 + r]! * y + m[8 + r]! * z);
  return out;
};

/** Nothing picked means the whole mesh, for steps where that makes sense. */
const some = (mesh: Mesh, picked: Picked) =>
  picked.ids.length ? picked : everything(mesh, picked.mode);

export function applyStep(mesh: Mesh, picked: Picked, step: Step): Edited {
  const need = (what: string) => {
    if (!picked.ids.length) throw new MeshError(`Pick ${what} first.`);
  };
  switch (step.kind) {
    case "move":
    case "turn":
    case "scale": {
      need("something");
      const follow = followers(mesh, picked, step.reach);
      const matrix =
        step.kind === "move"
          ? placeMatrix(step.by, [0, 0, 0], [1, 1, 1])
          : around(
              step.kind === "turn"
                ? placeMatrix([0, 0, 0], step.by, [1, 1, 1])
                : placeMatrix([0, 0, 0], [0, 0, 0], step.by),
              middleOf(mesh, picked),
            );
      return { mesh: transform(mesh, follow, matrix), picked };
    }
    case "inflate":
      need("something");
      return { mesh: inflate(mesh, followers(mesh, picked, step.reach), step.distance), picked };
    case "extrude":
      need("a face or an open edge");
      return extrude(mesh, picked, step);
    case "inset":
      need("a face");
      return inset(mesh, picked, step);
    case "bevel":
      need("an edge");
      return bevel(mesh, picked, step);
    case "loop":
      return loopCut(mesh, step.edge, step);
    case "bridge":
      return bridge(mesh, picked, step);
    case "weld":
      return mergeNear(mesh, some(mesh, picked), step.within);
    case "merge":
      return merge(mesh, picked);
    case "fill":
      return fill(mesh, some(mesh, picked));
    case "subdivide": {
      const chosen = some(mesh, picked);
      return subdivide(mesh, chosen, facesOf(mesh, chosen));
    }
    case "delete":
      return remove(mesh, picked);
    case "dissolve":
      return remove(mesh, picked, true);
    case "flip":
      return flip(mesh, some(mesh, picked));
    case "mark":
      return { mesh: mark(mesh, picked, step.mark, step.on), picked };
    case "shade":
      return { mesh: shade(mesh, chosenFaces(mesh, picked), step.smooth), picked };
    case "layout": {
      need("a face");
      const { home, faces } = layoutPieces(mesh);
      const pieces = new Set(chosenFaces(mesh, picked).map((f) => home[f]!));
      return {
        mesh: movePieces(
          mesh,
          [...pieces].flatMap((i) => faces[i] ?? []),
          step,
        ),
        picked,
      };
    }
    case "paint":
      return { mesh: paint(mesh, chosenFaces(mesh, picked), step.material), picked };
  }
}
export const chosenFaces = (mesh: Mesh, picked: Picked) =>
  convert(mesh, some(mesh, picked), "face").ids;

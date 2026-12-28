import type { Mesh } from "../mesh.ts";
import { bevel } from "../ops/bevel.ts";
import { edgesOver } from "../ops/edit.ts";
import { bounds } from "../surface.ts";
import type { M4 } from "../vec.ts";
import { type BooleanKind, combine } from "./boolean.ts";
import { array, mirror, thicken } from "./copies.ts";
import { type Axis, bend, type Range, relax, twist } from "./deform.ts";
import { levelsWithin, refine } from "./subdivide.ts";

/** A change that is worked out again each time, so that the mesh below stays editable. */
export type Modifier =
  | { kind: "mirror"; axis: Axis; at: number; cut: boolean; weld: number }
  | { kind: "array"; count: number; step: M4; weld: number }
  | { kind: "subdivide"; levels: number; smooth: boolean }
  | {
      kind: "bevel";
      width: number;
      segments: number;
      profile: number;
      /** Edges where the surface turns by more than this. */
      angle: number;
    }
  | { kind: "boolean"; how: BooleanKind; with: Mesh | null }
  | { kind: "thickness"; amount: number; side: number }
  | { kind: "smooth"; strength: number; repeat: number; keepSize: boolean }
  | { kind: "bend"; axis: Axis; angle: number; direction: number; range: Range }
  | { kind: "twist"; axis: Axis; angle: number; range: Range };

/** More than this and a step gives less, never a picture that does not come. */
export const MODIFIER_LIMITS = { corners: 6_000_000 } as const;

export interface Modified {
  mesh: Mesh;
  /** Why a step did nothing or less, by its place in the list. */
  problems: Map<number, string>;
}

export function modify(source: Mesh, list: readonly Modifier[]): Modified {
  let mesh = source;
  const problems = new Map<number, string>();
  list.forEach((step, i) => {
    try {
      mesh = one(mesh, step, (text) => problems.set(i, text));
    } catch (error) {
      problems.set(i, error instanceof Error ? error.message : "This step could not be done.");
    }
  });
  return { mesh, problems };
}

function one(mesh: Mesh, step: Modifier, say: (problem: string) => void): Mesh {
  switch (step.kind) {
    case "mirror":
      return mirror(mesh, step);
    case "array": {
      const most = Math.floor(MODIFIER_LIMITS.corners / mesh.cornerCount);
      if (step.count > most) say("Fewer copies: the mesh would get too large.");
      return array(mesh, { ...step, count: Math.max(1, Math.min(step.count, most)) });
    }
    case "subdivide": {
      const levels = levelsWithin(mesh, step.levels, MODIFIER_LIMITS.corners);
      if (levels < step.levels) say("Fewer levels: the mesh would get too large.");
      return refine(mesh, levels, step.smooth);
    }
    case "bevel": {
      const ids = edgesOver(mesh, step.angle);
      if (!ids.length || !(step.width > 0)) return mesh;
      return bevel(mesh, { mode: "edge", ids }, step).mesh;
    }
    case "boolean": {
      if (!step.with) {
        say("Pick a second object.");
        return mesh;
      }
      const result = combine(mesh, step.with, step.how);
      if (result.problem) say(result.problem);
      return result.mesh ?? mesh;
    }
    case "thickness":
      return thicken(mesh, step);
    case "smooth":
      return relax(mesh, step);
    case "bend":
      return bend(mesh, step);
    case "twist":
      return twist(mesh, step);
  }
}

/** A distance that counts as touching for a mesh of this size. */
export function touching(mesh: Mesh): number {
  const { min, max } = bounds(mesh);
  return Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-6) * 1e-4;
}

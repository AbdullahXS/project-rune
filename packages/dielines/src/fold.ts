/** Where the panels stand while a box is folded. Right-handed, y up, the printed side outwards. */
import { boundsOf, type Dieline } from "./dieline.ts";
import type { Panel } from "./kinds.ts";
import type { Point } from "./shape.ts";

export type Point3 = readonly [number, number, number];

/** A panel as something that turns around its crease. */
export interface Joint {
  panel: Panel;
  /** Flat place its own space starts at: the start of its crease. */
  origin: Point;
  /** From the origin of its parent. */
  position: Point3;
  axis: "x" | "y";
  /** Degrees around the axis when it is folded all the way. */
  full: number;
}

export function joints(d: Dieline): Joint[] {
  const origins = new Map<string, Point>();
  return d.net.panels.map((panel) => {
    const box = boundsOf(panel.outline);
    const middle: Point = [box.x + box.width / 2, box.y + box.height / 2];
    const origin: Point = panel.hinge?.[0] ?? middle;
    origins.set(panel.id, origin);
    const from = panel.parent ? (origins.get(panel.parent) as Point) : origin;
    const upright = panel.hinge ? panel.hinge[0][0] === panel.hinge[1][0] : false;
    // Folding back: the far end goes to negative z.
    const sign = upright ? Math.sign(middle[0] - origin[0]) : Math.sign(middle[1] - origin[1]);
    return {
      panel,
      origin,
      position: [origin[0] - from[0], from[1] - origin[1], 0],
      axis: upright ? "y" : "x",
      full: panel.hinge ? sign * (panel.angle ?? 90) : 0,
    };
  });
}

const STAGES = (d: Dieline) => Math.max(...d.net.panels.map((p) => p.stage)) + 1;

/** Degrees of a joint at a share of the way from flat (0) to closed (1). Panels take turns. */
export function turnAt(d: Dieline, joint: Joint, share: number): number {
  const stages = STAGES(d);
  const own = Math.min(1, Math.max(0, share * stages - joint.panel.stage));
  // Slow at both ends.
  return joint.full * own * own * (3 - 2 * own);
}

/** The place of a flat point of a panel in space. */
export function placeOf(d: Dieline, panelId: string, point: Point, share = 1): Point3 {
  const all = new Map(joints(d).map((j) => [j.panel.id, j]));
  let joint = all.get(panelId);
  if (!joint) throw new Error(`No panel ${panelId}`);
  let p: Point3 = [point[0] - joint.origin[0], joint.origin[1] - point[1], 0];
  while (joint) {
    const a = (turnAt(d, joint, share) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const [x, y, z]: Point3 = p;
    const turned: Point3 =
      joint.axis === "x"
        ? [x, y * cos - z * sin, y * sin + z * cos]
        : [x * cos + z * sin, y, z * cos - x * sin];
    p = [
      turned[0] + joint.position[0],
      turned[1] + joint.position[1],
      turned[2] + joint.position[2],
    ];
    joint = joint.panel.parent ? all.get(joint.panel.parent) : undefined;
  }
  return p;
}

import {
  bounds,
  connected,
  convert,
  edgeRing,
  everything,
  grow,
  invert,
  type Mesh,
  type Mode,
  nothing,
  type Picked,
  shrink,
} from "@rune/mesh";
import { isTypingTarget } from "../../editor/shortcuts.ts";
import type { Session } from "../session.ts";
import { lineOf } from "./sight.ts";
import { current, editMesh, type MeshTool, meshState, pick, runStep } from "./state.ts";
import type { Step } from "./steps.ts";

/** What keys, menus and buttons do while the points of a mesh are edited. */

export const MODES: readonly [Mode, string, string][] = [
  ["point", "Points", "1"],
  ["edge", "Edges", "2"],
  ["face", "Faces", "3"],
];

const change = (s: Session, next: (mesh: Mesh, picked: Picked) => Picked) => {
  const now = current(s);
  if (now) pick(s, next(now.mesh, now.picked));
};

export const setMode = (s: Session, mode: Mode) => change(s, (mesh, p) => convert(mesh, p, mode));

/** Lengths that suit the mesh: a step made by a button is seen, and not too much. */
export function sizeOf(mesh: Mesh): number {
  const { min, max } = bounds(mesh);
  const size = Math.max(...max.map((v, i) => v - min[i]!), 1e-3);
  const digits = 10 ** Math.floor(Math.log10(size / 5));
  return Math.round(size / 5 / digits) * digits;
}

/** The step a tool makes without a drag, or null for tools that only drag. */
export function firstStep(s: Session, tool: MeshTool): Step | null {
  const now = current(s);
  if (!now) return null;
  const { options, reach } = meshState(s).getState();
  const size = sizeOf(now.mesh);
  switch (tool) {
    case "move":
      return { kind: "move", by: [0, 0, 0], reach };
    case "turn":
      return { kind: "turn", by: [0, 0, 0], reach };
    case "scale":
      return { kind: "scale", by: [1, 1, 1], reach };
    case "extrude":
      return { kind: "extrude", distance: size, way: options.way };
    case "inset":
      return { kind: "inset", amount: size / 4, depth: 0, single: options.single };
    case "bevel":
      return {
        kind: "bevel",
        width: size / 5,
        segments: options.segments,
        profile: options.profile,
      };
    case "loop": {
      const edge = convert(now.mesh, now.picked, "edge").ids[0];
      return edge === undefined ? null : { kind: "loop", edge, count: options.count, slide: 0 };
    }
  }
}

export type MeshCommand =
  | "all"
  | "invert"
  | "none"
  | "connected"
  | "line"
  | "ring"
  | "grow"
  | "shrink"
  | "next"
  | "previous";

export function runCommand(s: Session, command: MeshCommand) {
  change(s, (mesh, p) => {
    const step = (by: number) => {
      const all = everything(mesh, p.mode).ids;
      const at = all.indexOf(p.ids.at(-1) ?? -1);
      const next = at < 0 ? (by > 0 ? 0 : all.length - 1) : (at + by + all.length) % all.length;
      return { mode: p.mode, ids: all.length ? [all[next]!] : [] };
    };
    switch (command) {
      case "all":
        return everything(mesh, p.mode);
      case "invert":
        return invert(mesh, p);
      case "none":
        return nothing(p.mode);
      case "connected":
        return p.ids.length ? connected(mesh, p) : p;
      case "grow":
        return grow(mesh, p);
      case "shrink":
        return shrink(mesh, p);
      case "next":
        return step(1);
      case "previous":
        return step(-1);
      case "line":
      case "ring": {
        const edges = convert(mesh, p, "edge").ids;
        const from = p.mode === "edge" ? edges : edges.slice(0, 1);
        const ids = new Set(
          from.flatMap((h) =>
            command === "line"
              ? lineOf(mesh, h)
              : edgeRing(mesh, h).rungs.map((e) => mesh.edge(e >= 0 ? e : -1 - e)),
          ),
        );
        return convert(
          mesh,
          { mode: "edge", ids: [...ids] },
          p.mode === "point" ? "point" : "edge",
        );
      }
    }
  });
}

const TOOL_KEYS: Record<string, MeshTool> = {
  w: "move",
  e: "turn",
  r: "scale",
  y: "scale",
  x: "extrude",
  i: "inset",
  b: "bevel",
  c: "loop",
};
const PICK_KEYS: Record<string, MeshCommand> = {
  l: "connected",
  ".": "next",
  ",": "previous",
};

/** True when the key was meant for the mesh. Everything else goes on to the composition. */
export function meshKey(s: Session, e: KeyboardEvent): boolean {
  const store = meshState(s);
  if (!s.view.getState().meshEdit || isTypingTarget(e.target)) return false;
  const el = e.target as HTMLElement | null;
  if (el?.closest?.("[role='menu'], [role='listbox'], [role='dialog'], [role='tree']"))
    return false;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === "a") runCommand(s, "all");
    else if (key === "i") runCommand(s, "invert");
    else if (key === "+" || key === "=") runCommand(s, "grow");
    else if (key === "-") runCommand(s, "shrink");
    else return false;
    return true;
  }
  if (e.altKey || store.getState().busy) return false;
  const mode = MODES.find(([, , k]) => k === e.key);
  if (mode) setMode(s, mode[0]);
  else if (TOOL_KEYS[key]) store.setState({ tool: TOOL_KEYS[key] });
  else if (PICK_KEYS[key]) runCommand(s, PICK_KEYS[key]);
  else if (key === "f") runStep(s, { kind: "fill" });
  else if (key === "m") runStep(s, { kind: "merge" });
  else if (key === "delete" || key === "backspace") {
    runStep(s, { kind: e.shiftKey ? "dissolve" : "delete" });
  } else if (key === "escape") {
    if (store.getState().picked.ids.length) runCommand(s, "none");
    else editMesh(s, null);
  } else return false;
  return true;
}

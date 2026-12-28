import type { TransitionKind } from "@rune/document";
import { snapToFrame } from "@rune/motion";
import * as act from "../actions.ts";
import type { Session } from "../session.ts";
import {
  CUT_TOOLS,
  type CutTool,
  closeGap,
  cut,
  type Edge,
  endAtLastClip,
  rippleDelete,
} from "./cut.ts";
import { edgeTransition, setTransition } from "./transitions.ts";

/** What the cutting tools do from the keyboard, the timeline bar and its menu. */

export const CUT_LABELS: Record<CutTool, string> = {
  select: "Select",
  ripple: "Ripple",
  roll: "Roll",
  slip: "Slip",
  slide: "Slide",
};
const STEPS: Record<Exclude<CutTool, "select">, string> = {
  ripple: "Ripple trim",
  roll: "Roll cut",
  slip: "Slip clip",
  slide: "Slide clip",
};
export const stepName = (tool: Exclude<CutTool, "select">) => STEPS[tool];

export const nextTool = (tool: CutTool, by: 1 | -1): CutTool =>
  CUT_TOOLS[(CUT_TOOLS.indexOf(tool) + by + CUT_TOOLS.length) % CUT_TOOLS.length] as CutTool;

export const setTool = (s: Session, tool: CutTool) => s.view.getState().set({ cut: tool });
export const setEdge = (s: Session, cutEdge: Edge) => s.view.getState().set({ cutEdge });

/** The picked clip and the others picked with it. */
function picked(s: Session) {
  const { cut: tool, cutEdge: edge, layers } = s.view.getState();
  const id = layers.at(-1);
  return tool === "select" || !id ? null : { tool, edge, id, ids: layers };
}

/** By whole frames with the tool in hand. Repeated presses are one step back. */
export function cutBy(s: Session, frames: number, coalesce = true): boolean {
  const what = picked(s);
  if (!what) return false;
  const comp = s.comp();
  const { ops } = cut(s.editor.getState().doc, comp, what, frames / comp.fps);
  s.run(ops, STEPS[what.tool], coalesce ? `cut:${what.tool}:${what.edge}:${what.id}` : undefined);
  return true;
}

/** Ripple and Roll take the edge to the playhead; the frame under it stays with an end. */
export function cutToPlayhead(s: Session, edge: Edge): boolean {
  const what = picked(s);
  if (!what || (what.tool !== "ripple" && what.tool !== "roll")) return false;
  const comp = s.comp();
  const layer = comp.layers[what.id];
  if (!layer) return false;
  const time = s.view.getState().time;
  const to = snapToFrame(edge === "end" ? time + 1 / comp.fps : time, comp.fps);
  setEdge(s, edge);
  s.run(
    cut(s.editor.getState().doc, comp, { ...what, edge }, to - layer[edge]).ops,
    STEPS[what.tool],
  );
  // The clip kept its place, so the frame under the playhead is now its first.
  if (what.tool === "ripple" && edge === "start") act.seek(s, layer.start);
  return true;
}

const tell = (s: Session, notice: string) => s.view.getState().set({ notice });

export function rippleRemove(s: Session) {
  const { layers } = s.view.getState();
  const { ops, error } = rippleDelete(s.comp(), layers);
  if (error) return tell(s, error);
  if (!s.run(ops, "Ripple delete")) {
    s.view.getState().selectLayers(layers.filter((id) => s.comp().layers[id]));
  }
}

export function removeGap(s: Session) {
  const comp = s.comp();
  const { layers, time } = s.view.getState();
  const { ops, error } = closeGap(comp, time, comp.layers[layers.at(-1) ?? ""]);
  if (error) tell(s, error);
  else s.run(ops, "Close gap");
}

/** Shift D: a dissolve at the edge of each picked clip that is nearer to the playhead. */
export function addTransitions(s: Session, kind: TransitionKind = "dissolve") {
  const comp = s.comp();
  const { layers, time } = s.view.getState();
  const taken = new Set<string>();
  const ops = layers.flatMap((id) => {
    const layer = comp.layers[id];
    if (!layer) return [];
    const edge = Math.abs(time - layer.start) <= Math.abs(layer.end - time) ? "start" : "end";
    if (edgeTransition(comp, layer, edge)) return [];
    const made = setTransition(comp, layer, edge, kind);
    // Two picked clips share the cut between them.
    const key = JSON.stringify(made);
    if (taken.has(key)) return [];
    taken.add(key);
    return made;
  });
  s.run(ops, "Add transition");
}

export const trimComposition = (s: Session) => s.run(endAtLastClip(s.comp()), "Set length");

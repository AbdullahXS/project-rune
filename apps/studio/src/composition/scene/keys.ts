import type { Session } from "../session.ts";
import type { SceneTool } from "../view-store.ts";
import { lookAt, lookFrom, sceneAt, toggleFree } from "./look.ts";
import type { Side } from "./orbit.ts";

/** Keys while a scene is worked on, as in most 3D programs: a row under the left hand. */

const TOOLS: Record<string, SceneTool> = { q: "select", w: "move", e: "rotate", r: "scale" };
const VIEWS: Record<string, Side> = { Numpad1: "front", Numpad3: "right", Numpad7: "top" };
const BEHIND: Record<string, Side> = { Numpad1: "back", Numpad3: "left", Numpad7: "bottom" };

/** True when the key was meant for the scene. Everything else goes on to the composition. */
export function sceneKey(s: Session, e: KeyboardEvent): boolean {
  if (e.altKey || s.view.getState().meshEdit || !sceneAt(s)) return false;
  const mod = e.ctrlKey || e.metaKey;
  const side = (mod ? BEHIND : VIEWS)[e.code];
  if (side && !e.shiftKey) lookFrom(s, side);
  else if (mod || e.shiftKey) return false;
  else if (TOOLS[e.key.toLowerCase()]) s.view.getState().set({ tool: TOOLS[e.key.toLowerCase()]! });
  else if (e.code === "Numpad0") toggleFree(s);
  else if (e.key.toLowerCase() === "f") return lookAt(s);
  else return false;
  return true;
}

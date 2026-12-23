import { isTypingTarget } from "../editor/shortcuts.ts";
import * as act from "./actions.ts";
import type { Session } from "./session.ts";

/** The composition workspace's own keys, as in After Effects where the browser leaves them free. */

type KeyLike = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

export type CompAction =
  | "play"
  | "home"
  | "end"
  | "prevFrame"
  | "nextFrame"
  | "back10"
  | "forward10"
  | "prevKey"
  | "nextKey"
  | "position"
  | "scale"
  | "rotation"
  | "opacity"
  | "anchor"
  | "animated"
  | "goIn"
  | "goOut"
  | "moveStart"
  | "moveEnd"
  | "trimStart"
  | "trimEnd"
  | "easyEase"
  | "easeIn"
  | "easeOut"
  | "duplicate"
  | "split"
  | "delete"
  | "copy"
  | "paste"
  | "undo"
  | "redo"
  | "selectAll"
  | "deselect"
  | "layerUp"
  | "layerDown"
  | "workStart"
  | "workEnd"
  | "graph"
  | "zoomIn"
  | "zoomOut"
  | "fit"
  | "toolMove"
  | "toolRotate"
  | "toolScale"
  | `nudge:${number}:${number}`;

const PLAIN: Record<string, CompAction> = {
  " ": "play",
  home: "home",
  end: "end",
  pageup: "prevFrame",
  pagedown: "nextFrame",
  j: "prevKey",
  k: "nextKey",
  p: "position",
  s: "scale",
  r: "rotation",
  t: "opacity",
  a: "anchor",
  u: "animated",
  i: "goIn",
  o: "goOut",
  delete: "delete",
  backspace: "delete",
  escape: "deselect",
  b: "workStart",
  n: "workEnd",
  "=": "zoomIn",
  "+": "zoomIn",
  "-": "zoomOut",
  "0": "fit",
  w: "toolMove",
  e: "toolRotate",
  y: "toolScale",
};

export function resolveCompShortcut(e: KeyLike): CompAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  // By position: Alt and Shift change what these keys type on several layouts.
  const bracket = e.code === "BracketLeft" ? "[" : e.code === "BracketRight" ? "]" : null;
  if (mod && !e.altKey) {
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    if (key === "y") return "redo";
    if (key === "d") return e.shiftKey ? "split" : "duplicate";
    if (key === "c") return "copy";
    if (key === "v") return "paste";
    if (key === "a") return "selectAll";
    if (bracket) return bracket === "]" ? "layerUp" : "layerDown";
    if (key === "arrowleft") return e.shiftKey ? "back10" : "prevFrame";
    if (key === "arrowright") return e.shiftKey ? "forward10" : "nextFrame";
    return null;
  }
  if (mod) return null;
  if (bracket)
    return e.altKey
      ? bracket === "["
        ? "trimStart"
        : "trimEnd"
      : bracket === "["
        ? "moveStart"
        : "moveEnd";
  if (e.altKey) return null;
  const arrow = ARROWS[e.key];
  if (arrow) {
    const by = e.shiftKey ? 10 : 1;
    return `nudge:${arrow[0] * by}:${arrow[1] * by}`;
  }
  if (e.key === "F9") return e.shiftKey ? "easeIn" : "easyEase";
  if (e.shiftKey) {
    if (key === "f3") return "graph";
    if (key === "f9") return "easeIn";
    if (key === "pageup") return "back10";
    if (key === "pagedown") return "forward10";
    return key === "+" ? "zoomIn" : null;
  }
  return PLAIN[key] ?? null;
}

const TOOLS = { toolMove: "move", toolRotate: "rotate", toolScale: "scale" } as const;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Widgets that move through themselves with arrows, space or letters. */
const ownsKey = (target: EventTarget | null, key: string) => {
  const el = target as HTMLElement | null;
  if (!el?.closest) return false;
  if (el.closest("[role='menu'], [role='listbox'], [role='dialog']")) return true;
  if (key === " " || key === "Enter") {
    return Boolean(el.closest("button, [role='button'], [role='radio'], [role='switch'], a[href]"));
  }
  return key.startsWith("Arrow") && Boolean(el.closest("[role='radiogroup'], [role='slider']"));
};

export function handleCompKey(s: Session, e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return false;
  // F-keys are no text, so they work from a number field too.
  if (isTypingTarget(e.target) && e.key !== "F9") return false;
  if (ownsKey(e.target, e.key)) return false;
  const action = resolveCompShortcut(e);
  if (!action) return false;
  if (action.startsWith("nudge:")) {
    const [, dx = 0, dy = 0] = action.split(":").map(Number);
    if (!act.nudge(s, dx, dy)) return false;
    e.preventDefault();
    return true;
  }
  e.preventDefault();
  const view = s.view.getState();
  const editor = s.editor.getState();
  switch (action) {
    case "play":
      if (!e.repeat) act.togglePlay(s);
      break;
    case "home":
      act.seek(s, 0);
      break;
    case "end":
      act.seek(s, s.comp().duration);
      break;
    case "prevFrame":
    case "nextFrame":
      view.play(false);
      act.stepFrames(s, action === "prevFrame" ? -1 : 1);
      break;
    case "back10":
    case "forward10":
      act.stepFrames(s, action === "back10" ? -10 : 10);
      break;
    case "prevKey":
    case "nextKey":
      act.jump(s, action === "prevKey" ? -1 : 1);
      break;
    case "position":
    case "scale":
    case "rotation":
    case "opacity":
    case "anchor":
    case "animated":
      act.reveal(s, action);
      break;
    case "goIn":
    case "goOut":
      act.goEdge(s, action === "goIn" ? "start" : "end");
      break;
    case "moveStart":
    case "moveEnd":
      act.alignToPlayhead(s, action === "moveStart" ? "start" : "end");
      break;
    case "trimStart":
    case "trimEnd":
      act.trimToPlayhead(s, action === "trimStart" ? "start" : "end");
      break;
    case "easyEase":
      act.ease(s, "easy");
      break;
    case "easeIn":
    case "easeOut":
      act.ease(s, action === "easeIn" ? "in" : "out");
      break;
    case "duplicate":
      act.duplicate(s);
      break;
    case "split":
      act.split(s);
      break;
    case "delete":
      act.remove(s);
      break;
    case "copy":
      act.copy(s);
      break;
    case "paste":
      act.paste(s);
      break;
    case "undo":
      editor.undo();
      break;
    case "redo":
      editor.redo();
      break;
    case "selectAll":
      act.selectAll(s);
      break;
    case "deselect":
      act.deselect(s);
      break;
    case "layerUp":
    case "layerDown":
      act.reorder(s, action === "layerUp" ? 1 : -1);
      break;
    case "workStart":
    case "workEnd":
      act.setWorkEdge(s, action === "workStart" ? 0 : 1);
      break;
    case "toolMove":
    case "toolRotate":
    case "toolScale":
      view.set({ tool: TOOLS[action] });
      break;
    case "graph":
      view.set({ graph: !view.graph });
      break;
    case "zoomIn":
    case "zoomOut":
    case "fit":
      window.dispatchEvent(new CustomEvent("rune:timeline-zoom", { detail: action }));
      break;
  }
  return true;
}

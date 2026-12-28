import { isTypingTarget } from "../editor/shortcuts.ts";
import * as act from "./actions.ts";
import type { CutTool } from "./film/cut.ts";
import * as cut from "./film/cut-actions.ts";
import { switchCamera } from "./film/multicam-actions.ts";
import { sceneKey } from "./scene/keys.ts";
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
  | "rippleDelete"
  | "closeGap"
  | "transition"
  | `cut:${CutTool}`
  | `cutBy:${number}`
  | `camera:${number}`
  | `recamera:${number}`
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
  v: "cut:select",
};

/** Premiere's letters with Shift, because they mean something else here without it. */
const SHIFTED: Record<string, CompAction> = {
  f3: "graph",
  f9: "easeIn",
  pageup: "back10",
  pagedown: "forward10",
  "+": "zoomIn",
  delete: "rippleDelete",
  backspace: "rippleDelete",
  g: "closeGap",
  d: "transition",
  b: "cut:ripple",
  n: "cut:roll",
  y: "cut:slip",
  u: "cut:slide",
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
  // By position: Shift changes what the number keys type.
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code ?? "")?.[1];
  if (digit && !e.altKey) return `${e.shiftKey ? "recamera" : "camera"}:${Number(digit)}`;
  const arrow = ARROWS[e.key];
  if (e.altKey) return arrow?.[0] ? `cutBy:${arrow[0] * (e.shiftKey ? 10 : 1)}` : null;
  if (arrow) {
    const by = e.shiftKey ? 10 : 1;
    return `nudge:${arrow[0] * by}:${arrow[1] * by}`;
  }
  if (e.key === "F9") return e.shiftKey ? "easeIn" : "easyEase";
  if (e.shiftKey) return SHIFTED[key] ?? null;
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
  if (sceneKey(s, e)) {
    e.preventDefault();
    return true;
  }
  const action = resolveCompShortcut(e);
  if (!action) return false;
  if (action.startsWith("nudge:")) {
    const [, dx = 0, dy = 0] = action.split(":").map(Number);
    if (!act.nudge(s, dx, dy)) return false;
    e.preventDefault();
    return true;
  }
  if (action.startsWith("cutBy:")) {
    // Taken either way: the browser would go back a page.
    e.preventDefault();
    return cut.cutBy(s, Number(action.slice(6)));
  }
  if (action.startsWith("camera:") || action.startsWith("recamera:")) {
    const [kind, angle] = action.split(":");
    if (e.repeat || !switchCamera(s, Number(angle), kind === "recamera")) return false;
    e.preventDefault();
    return true;
  }
  if (action.startsWith("cut:")) {
    e.preventDefault();
    cut.setTool(s, action.slice(4) as CutTool);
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
      if (!cut.cutToPlayhead(s, action === "trimStart" ? "start" : "end")) {
        act.trimToPlayhead(s, action === "trimStart" ? "start" : "end");
      }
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
    case "rippleDelete":
      cut.rippleRemove(s);
      break;
    case "closeGap":
      cut.removeGap(s);
      break;
    case "transition":
      cut.addTransitions(s);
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
      if (view.cut !== "select") cut.setTool(s, "select");
      else act.deselect(s);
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

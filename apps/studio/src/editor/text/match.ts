/** Taking the type look from another text on the canvas by clicking it. */
import type { Operation, RuneNode, StyleKey, StyleProps, StyleTarget } from "@rune/document";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { run } from "../commands.ts";
import { effectiveText } from "../inspector/effective.ts";
import { mergedStyle, resolveTarget } from "../inspector/style-target.ts";
import { endPreview, previewLooks } from "./canvas-preview.ts";

/** Everything that makes the look of letters; the layout of the element stays its own. */
export const LOOK_KEYS = [
  "textStyle",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontCaps",
  "fontFeatures",
  "fontAxes",
  "lineHeight",
  "letterSpacing",
  "textTransform",
  "textDecoration",
  "decorationStyle",
  "decorationThickness",
  "decorationOffset",
  "decorationColor",
  "textStroke",
  "textGradient",
  "color",
] as const satisfies readonly StyleKey[];

const TEXTS = new Set(["text", "heading", "button", "link"]);
const pick = (from: StyleProps | undefined): StyleProps =>
  Object.fromEntries(
    LOOK_KEYS.flatMap((k) => (from?.[k] === undefined ? [] : [[k, from[k]]])),
  ) as StyleProps;

/** What a text shows without saying so: sizes of headings, fonts and colours from around it. */
function unspoken(store: EditorStore, node: RuneNode, spoken: StyleProps): StyleProps {
  const css = getBridge(store)?.style(node.id);
  if (!css) return {};
  const { dna } = store.getState().doc;
  const out: Record<string, unknown> = {};
  const styled = spoken.textStyle !== undefined;
  const number = (key: StyleKey) => Number(effectiveText(key, css));
  if (!spoken.fontFamily && !styled) {
    const family = css.fontFamily.split(",")[0]?.replace(/["']/g, "").trim();
    const key = Object.keys(dna.font).find((k) => dna.font[k]?.family === family);
    if (key) out.fontFamily = { token: `font.${key}` };
  }
  if (!styled) {
    for (const key of ["fontSize", "fontWeight", "lineHeight", "letterSpacing"] as const) {
      const n = number(key);
      if (spoken[key] === undefined && Number.isFinite(n)) out[key] = n;
    }
  }
  if (!spoken.color) {
    const hex = effectiveText("color", css);
    const own = Object.keys(dna.color).find((k) => dna.color[k]?.value.toLowerCase() === hex);
    if (hex) out.color = own ? { token: `color.${own}` } : hex;
  }
  return out as StyleProps;
}

export function matchOps(store: EditorStore, from: RuneNode, to: readonly string[]): Operation[] {
  const { viewport } = store.getState();
  const target = resolveTarget(viewport, null);
  const looks: [StyleTarget, StyleProps][] = [];
  if (target === "base") {
    const base = pick(from.style.base);
    looks.push(["base", { ...unspoken(store, from, base), ...base }]);
    for (const size of ["tablet", "mobile"] as const) looks.push([size, pick(from.style[size])]);
  } else {
    const now = pick(mergedStyle(from.style, viewport));
    looks.push([target, { ...unspoken(store, from, now), ...now }]);
  }
  const nodes = store.getState().doc.nodes;
  return to.flatMap((nodeId) =>
    looks.flatMap(([size, set]): Operation[] => {
      const has = nodes[nodeId]?.style[size];
      const unset = LOOK_KEYS.filter((k) => !(k in set) && has?.[k] !== undefined);
      if (Object.keys(set).length === 0 && unset.length === 0) return [];
      return [
        {
          type: "node.updateStyle",
          params: { nodeId, target: size, set, ...(unset.length > 0 && { unset }) },
        },
      ];
    }),
  );
}

const active = createStore<{ stop: (() => void) | null }>(() => ({ stop: null }));
export const useMatching = () => useStore(active, (s) => s.stop !== null);
export const stopMatch = () => active.getState().stop?.();

/** The next text clicked on the canvas gives its look to `ids`. Pointing at one shows it. */
export function startMatch(store: EditorStore, ids: readonly string[]): void {
  stopMatch();
  const docs = [...document.querySelectorAll<HTMLIFrameElement>("iframe.canvas-frame")].flatMap(
    (f) => f.contentDocument ?? [],
  );
  const undo: (() => void)[] = [];
  const on = (target: EventTarget, name: string, fn: (e: never) => void) => {
    target.addEventListener(name, fn as EventListener, true);
    undo.push(() => target.removeEventListener(name, fn as EventListener, true));
  };
  const nodeAt = (e: Event): RuneNode | null => {
    const id = (e.target as Element | null)
      ?.closest?.("[data-rune-id]")
      ?.getAttribute("data-rune-id");
    const node = id ? store.getState().doc.nodes[id] : undefined;
    return node && TEXTS.has(node.type) && !ids.includes(node.id) ? node : null;
  };
  let over: string | null = null;
  const stop = () => {
    for (const fn of undo) fn();
    endPreview();
    active.setState({ stop: null });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    stop();
  };
  for (const doc of docs) {
    const view = doc.defaultView;
    if (!view) continue;
    const style = doc.createElement("style");
    style.textContent = "*{cursor:crosshair!important}";
    doc.head.append(style);
    undo.push(() => style.remove());
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    for (const name of ["pointerup", "mousedown", "mouseup", "dblclick"]) on(view, name, swallow);
    on(view, "pointerdown", swallow);
    on(view, "click", (e: Event) => {
      swallow(e);
      const node = nodeAt(e);
      if (!node) return stop();
      const ops = matchOps(store, node, ids);
      stop();
      run(store, ops, "Match type");
    });
    on(view, "pointermove", (e: Event) => {
      e.stopImmediatePropagation();
      const node = nodeAt(e);
      if ((node?.id ?? null) === over) return;
      over = node?.id ?? null;
      if (!node) return endPreview();
      const { viewport } = store.getState();
      const now = pick(mergedStyle(node.style, viewport));
      const look = { ...unspoken(store, node, now), ...now };
      previewLooks(ids.map((nodeId) => ({ nodeId, look })));
    });
    on(view, "keydown", onKey);
  }
  on(window, "keydown", onKey);
  // A click anywhere else means something else.
  on(window, "pointerdown", (e: Event) => {
    if (!(e.target as Element | null)?.closest?.("[data-match]")) stop();
  });
  // The quick bar of the selection would lie over the texts to choose from.
  document.body.dataset.textMatch = "";
  undo.push(() => {
    delete document.body.dataset.textMatch;
  });
  active.setState({ stop });
}

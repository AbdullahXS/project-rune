/** The element as the canvas draws it: copies of it for previews, and a look forced onto it. */
import { compileNodeParts, compileStyleProps, nodeClass } from "@rune/compiler";
import type { RuneDocument, StyleProps, StyleState } from "@rune/document";
import { useEffect } from "react";
import type { Viewport } from "../../store/editor-store.ts";
import { useEditorStore } from "../store-context.tsx";
import { mergedStyle } from "./style-target.ts";

export function liveElement(nodeId: string): HTMLElement | null {
  const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Page preview"]');
  return (
    frame?.contentDocument?.querySelector<HTMLElement>(`[data-rune-id="${CSS.escape(nodeId)}"]`) ??
    null
  );
}

/** Object URLs the canvas already made for the pictures behind an element. */
function urlIn(doc: Document, nodeId: string): string | undefined {
  const css = doc.querySelector(`style[data-node="${CSS.escape(nodeId)}"]`)?.textContent ?? "";
  return /url\("((?:blob|data):[^"]+)"\)/.exec(css)?.[1];
}

const SEE_THROUGH = /^(?:transparent|rgba\(\d+, \d+, \d+, 0\))$/;

/** The first thing painted behind an element. */
export function behindElement(el: HTMLElement): string {
  const view = el.ownerDocument.defaultView!;
  for (let at = el.parentElement; at; at = at.parentElement) {
    const colour = view.getComputedStyle(at).backgroundColor;
    if (!SEE_THROUGH.test(colour)) return colour;
  }
  return "rgb(255, 255, 255)";
}

const INHERITED = [
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
] as const;

/** More than this inside an element, and its copy shows only its own box. */
const MAX_PARTS = 120;

export interface Copy {
  element: HTMLElement;
  /** Rules for the copy and everything in it, at the current screen size. */
  css: string;
  /** Styles the original inherits from around it. */
  inherited: string;
  behind: string;
  width: number;
  height: number;
  fontSize: number;
}

/** A copy of an element that can stand outside the canvas. Null before the canvas has drawn it. */
export function copyElement(doc: RuneDocument, nodeId: string, viewport: Viewport): Copy | null {
  const live = liveElement(nodeId);
  const view = live?.ownerDocument.defaultView;
  if (!live || !view || !doc.nodes[nodeId]) return null;
  const element = document.importNode(live, live.querySelectorAll("*").length <= MAX_PARTS);
  const parts = [element, ...element.querySelectorAll<HTMLElement>("*")];
  const ids = new Set<string>();
  for (const part of parts) {
    for (const name of part.classList) if (name.startsWith("r-")) ids.add(name.slice(2));
    part.removeAttribute("data-rune-id");
    part.removeAttribute("id");
    part.removeAttribute("href");
    if (part === element) part.removeAttribute("style");
  }
  // The element's own rules come last, as an instance's do after its component's.
  ids.delete(nodeId);
  const base = live.ownerDocument.getElementById("rune-css")?.textContent ?? "";
  const rules = [...ids, nodeId].flatMap((id) => {
    const node = doc.nodes[id];
    if (!node) return [];
    const flat = {
      ...node,
      hidden: false,
      style: { base: mergedStyle(node.style, viewport) },
    } as typeof node;
    return (
      compileNodeParts(flat, {
        node: (n) => doc.nodes[n],
        assetUrl: () => urlIn(live.ownerDocument, id),
        assetSize: (a) => {
          const asset = doc.assets[a];
          return asset?.kind === "image" ? asset.storage : undefined;
        },
      }).base ?? []
    );
  });
  const around = view.getComputedStyle(live.parentElement ?? live);
  return {
    element,
    css: [base.replaceAll(":root{", ":host{"), ...rules].join("\n"),
    inherited: INHERITED.map((name) => `${name}:${around.getPropertyValue(name)}`).join(";"),
    behind: behindElement(live),
    // Rounded up, so a row that just fitted does not wrap in the copy.
    width: Math.ceil(live.offsetWidth) + 1,
    height: live.offsetHeight,
    fontSize: Number.parseFloat(view.getComputedStyle(live).fontSize) || 16,
  };
}

/** Rules that win over an element's own, for a state that is not really happening. */
export function forcedCss(nodeId: string, props: StyleProps): string {
  const live = liveElement(nodeId);
  const decls = compileStyleProps(props, {
    assetUrl: () => (live ? urlIn(live.ownerDocument, nodeId) : undefined),
  });
  const sel = `.${nodeClass(nodeId)}`;
  return decls.length > 0 ? `${sel}${sel}${sel}${sel}{${decls.join(";")}}` : "";
}

/** While a state is being edited, the canvas shows the elements in it. */
export function useStateOnCanvas(
  nodes: readonly { id: string; style: Partial<Record<StyleState, StyleProps>> }[],
  state: StyleState | null,
): void {
  const store = useEditorStore();
  const css = state ? nodes.map((n) => forcedCss(n.id, n.style[state] ?? {})).join("\n") : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page is another frame
  useEffect(() => {
    if (!css) return;
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Page preview"]');
    const head = frame?.contentDocument?.head;
    if (!head) return;
    const style = head.ownerDocument.createElement("style");
    style.dataset.runeState = "";
    style.textContent = css;
    head.append(style);
    return () => style.remove();
  }, [css, store.getState().activePageId]);
}

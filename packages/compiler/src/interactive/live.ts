/** The markup, styles and script that make interactions work in a page. */
import {
  actionsOf,
  type Interactions,
  instanceComponents,
  type Rule,
  type RuneDocument,
  type RuneNode,
} from "@rune/document";
import { type ElementNode, element } from "@rune/graphics";
import { madeOf } from "../editorial/made.ts";
import { cssColor } from "../style-css.ts";
import { RUNTIME_SOURCE } from "./runtime.generated.ts";
import {
  conditionHolds,
  type InteractionData,
  type InteractionState,
  type Vars,
} from "./runtime.ts";

export function initialVars(doc: Pick<RuneDocument, "variables">): Vars {
  return Object.fromEntries(Object.values(doc.variables ?? {}).map((v) => [v.id, v.value]));
}

/** An element as it is before anyone has clicked anything: for pictures, prints and the canvas. */
export function initialNode(doc: Pick<RuneDocument, "variables">, node: RuneNode): RuneNode {
  const { bind } = node;
  if (!bind) return node;
  const vars = initialVars(doc);
  let out = node;
  if (bind.shown && !conditionHolds(bind.shown, vars)) out = { ...out, hidden: true };
  if (bind.text !== undefined && "text" in out.props) {
    const { runs: _runs, ...props } = out.props as { text: string; runs?: unknown };
    out = { ...out, props: { ...props, text: String(vars[bind.text] ?? "") } } as RuneNode;
    // Lines set for the words it had do not fit the new ones.
    const made = madeOf(out);
    if (made?.lines) {
      const { lines: _lines, ...rest } = made;
      out = { ...out, ...{ made: rest } };
    }
  }
  return out;
}

const focusable = (el: ElementNode): boolean =>
  el.children.some(
    (c) =>
      typeof c !== "string" &&
      (c.tag === "a" || c.tag === "button" || c.attrs.tabindex !== undefined || focusable(c)),
  );

const mapped = (rules: readonly Rule[], href: (value: string) => string) =>
  rules.map((rule) => ({
    ...rule,
    actions: rule.actions.map((a) => (a.do === "go" ? { ...a, href: href(a.href) } : a)),
  }));

const delayed = (
  { after, rules }: NonNullable<Interactions["delay"]>,
  href: (value: string) => string,
): string => JSON.stringify({ after, rules: mapped(rules, href) });

/** What a page does by itself. A page is no element, so an unseen one carries it. */
export const pageDelay = (
  root: RuneNode | undefined,
  href: (value: string) => string,
): ElementNode[] =>
  root?.interactions?.delay
    ? [element("span", { hidden: "", "data-delay": delayed(root.interactions.delay, href) })]
    : [];

/** Adds what the runtime needs to an element's markup, and what a keyboard needs to reach it. */
export function makeLive(
  doc: RuneDocument,
  node: RuneNode,
  el: ElementNode,
  href: (value: string) => string,
): void {
  const { attrs } = el;
  const { click, hover, delay } = node.interactions ?? {};
  if (click) attrs["data-ix"] = JSON.stringify(mapped(click, href));
  if (hover) attrs["data-hover"] = JSON.stringify(mapped(hover, href));
  if (delay) attrs["data-delay"] = delayed(delay, href);
  // What the pointer does by coming over it, a key and a finger do by pressing it.
  if (click || hover) {
    if (el.tag !== "button" && attrs.href === undefined) {
      attrs.tabindex = "0";
      // A button hides what is inside it from screen readers, so a card with links is not one.
      if (!focusable(el)) attrs.role = "button";
    }
    const pressed = (click ?? hover ?? []).flatMap((rule) => rule.actions);
    if (pressed.some((a) => a.do === "open" || a.do === "swap")) {
      attrs["aria-haspopup"] = "dialog";
    }
  }
  if (node.bind?.shown) {
    attrs["data-show"] = JSON.stringify(node.bind.shown);
    if (conditionHolds(node.bind.shown, initialVars(doc))) delete attrs.hidden;
    else attrs.hidden = "";
  }
  if (node.bind?.text !== undefined) {
    attrs["data-text"] = node.bind.text;
    attrs["aria-live"] = "polite";
    el.children = [String(initialVars(doc)[node.bind.text] ?? "")];
  }
}

/** The attributes `makeLive` may set, for exporters that place them elsewhere. */
export const LIVE_ATTRIBUTES = [
  "data-ix",
  "data-hover",
  "data-delay",
  "data-show",
  "data-text",
  "tabindex",
  "role",
  "aria-haspopup",
  "aria-live",
  "hidden",
] as const;

/** Every node drawn below these roots, components and swapped parts included. */
function drawn(doc: RuneDocument, rootIds: readonly string[]): RuneNode[] {
  const seen = new Set<string>();
  const out: RuneNode[] = [];
  const visit = (id: string) => {
    const node = doc.nodes[id];
    if (!node || seen.has(id)) return;
    seen.add(id);
    out.push(node);
    node.children.forEach(visit);
    if (node.type !== "instance") return;
    for (const componentId of instanceComponents(node)) {
      const root = doc.components?.[componentId]?.rootId;
      if (root) visit(root);
    }
  };
  rootIds.forEach(visit);
  return out;
}

/** The overlays that can be opened from a page, also from one another. */
export function overlaysOf(doc: RuneDocument, pageId: string): string[] {
  const out: string[] = [];
  const visit = (id: string) => {
    const root = doc.pages[id]?.rootId;
    if (!root) return;
    for (const node of drawn(doc, [root])) {
      for (const action of actionsOf(node)) {
        if (action.do !== "open" && action.do !== "swap") continue;
        if (action.pageId === pageId || out.includes(action.pageId)) continue;
        if (!doc.pages[action.pageId]?.overlay) continue;
        out.push(action.pageId);
        visit(action.pageId);
      }
    }
  };
  visit(pageId);
  return out;
}

/** Whether pages need the runtime at all. */
export const isInteractive = (doc: RuneDocument, pageIds: readonly string[]): boolean =>
  drawn(
    doc,
    pageIds.flatMap((id) => doc.pages[id]?.rootId ?? []),
  ).some((n) => n.interactions || n.bind);

/** Whether any screen of a site comes in with a transition. Every page has to know how, then. */
export const hasScreenMoves = (doc: RuneDocument): boolean =>
  drawn(
    doc,
    doc.pageOrder.flatMap((id) => doc.pages[id]?.rootId ?? []),
  ).some((n) => actionsOf(n).some((a) => a.do === "go" && a.transition));

export function interactionData(doc: RuneDocument): InteractionData {
  const modes: InteractionData["modes"] = {};
  for (const node of Object.values(doc.nodes)) {
    for (const action of actionsOf(node)) {
      if (action.do !== "mode") continue;
      modes[action.groupId] ??= [];
      const list = modes[action.groupId] as string[];
      if (!list.includes(action.modeId)) list.push(action.modeId);
    }
  }
  return { key: `rune-${doc.id}`, vars: initialVars(doc), modes };
}

export const freshState = (doc: RuneDocument): InteractionState => ({
  vars: initialVars(doc),
  modes: {},
});

/** `interactions.js` of an exported site. */
export const interactionScript = (doc: RuneDocument): string =>
  `(()=>{"use strict";\n${RUNTIME_SOURCE}\nstartInteractions(document,${JSON.stringify(
    interactionData(doc),
  )});\n})();\n`;

const PLACES: Record<string, string> = {
  centre: "center",
  top: "start center",
  bottom: "end center",
  left: "center start",
  right: "center end",
  "top-left": "start",
  "top-right": "start end",
  "bottom-left": "end start",
  "bottom-right": "end",
  trigger: "start",
};

const DEFAULT_WIDTH = 480;

/** Base rules, which an element's own style may override. */
export const LIVE_CSS = [
  "[hidden]{display:none !important}",
  "[data-ix]{cursor:pointer}",
  // The dialog covers the window and its own ground is the backdrop, so a click beside the panel
  // lands on the dialog itself.
  ".ov{position:fixed;inset:0;box-sizing:border-box;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;color:inherit;overflow:hidden}",
  ".ov[open]{display:grid}",
  ".ov::backdrop{background:transparent}",
  ".ov:focus-visible{outline:none}",
  ".ov-b{position:relative;max-width:100%;max-height:100%;overflow:auto;background:var(--ov-bg);color:var(--ov-ink)}",
  "html:has(.ov[open]){overflow:hidden}",
  "@keyframes ov-in{from{opacity:0}}",
  "@media (prefers-reduced-motion:no-preference){.ov[open]{animation:ov-in 160ms ease-out}}",
].join("\n");

/** The browser shows both pages at once; the runtime moves them. Without it they simply change. */
export const PAGE_MOVES_CSS = [
  "@view-transition{navigation:auto}",
  "::view-transition-group(root),::view-transition-old(root),::view-transition-new(root){animation:none}",
  "::view-transition-old(root),::view-transition-new(root){mix-blend-mode:normal}",
].join("\n");

/** Position, backdrop and size of each overlay. After the node rules, which it completes. */
export function overlayCss(
  doc: RuneDocument,
  pageIds: readonly string[],
  nodeClass: (id: string) => string,
): string[] {
  return pageIds.flatMap((id) => {
    const page = doc.pages[id];
    if (!page?.overlay) return [];
    const { position, offset, backdrop, width } = page.overlay;
    const color = backdrop && cssColor(backdrop.color);
    const percent = Math.round((backdrop?.opacity ?? 0) * 100);
    const rules = [
      `place-items:${PLACES[position]}`,
      ...(offset && position !== "trigger" ? [`padding:${offset}px`] : []),
      ...(color ? [`background:color-mix(in srgb, ${color} ${percent}%, transparent)`] : []),
    ];
    const size = page.artboard
      ? `width:${page.artboard.width}px;height:${page.artboard.height}px`
      : `width:${width ?? DEFAULT_WIDTH}px;height:auto`;
    return [
      `#ov-${id}{${rules.join(";")};}`,
      `.ov-b.${nodeClass(page.rootId)}{${size};min-height:0;}`,
    ];
  });
}

/** One overlay as a dialog, closed until the runtime opens it. */
export function overlayElement(
  doc: RuneDocument,
  pageId: string,
  className: string,
  children: ElementNode[],
): ElementNode {
  const page = doc.pages[pageId];
  const overlay = page?.overlay;
  return element(
    "dialog",
    {
      class: "ov",
      id: `ov-${pageId}`,
      "aria-label": page?.name ?? "",
      "data-at": overlay?.position ?? "centre",
      ...(overlay?.offset && { "data-offset": String(overlay.offset) }),
      ...(overlay?.closeOutside === false && { "data-outside": "off" }),
      ...(overlay?.closeEscape === false && { "data-escape": "off" }),
    },
    [element("div", { class: `ov-b ${className}` }, children)],
  );
}

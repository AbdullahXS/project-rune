import type { StyleKey, StyleSet, StyleTarget } from "@rune/document";
import type { Viewport } from "../../store/editor-store.ts";

/** Viewport + hover toggle decide which style bucket an edit writes to. */
export function resolveTarget(viewport: Viewport, hover: boolean): StyleTarget {
  if (hover) return "hover";
  return viewport === "desktop" ? "base" : viewport;
}

export const TARGET_LABEL: Record<StyleTarget, string> = {
  base: "Desktop",
  tablet: "Tablet",
  mobile: "Mobile",
  hover: "Hover",
};

/** Targets that contribute to `target`, most specific first (desktop-first cascade). */
export function inheritanceChain(target: StyleTarget, viewport: Viewport): StyleTarget[] {
  switch (target) {
    case "base":
      return ["base"];
    case "tablet":
      return ["tablet", "base"];
    case "mobile":
      return ["mobile", "tablet", "base"];
    case "hover":
      return ["hover", ...inheritanceChain(resolveTarget(viewport, false), viewport)];
  }
}

export type ValueState<V = unknown> =
  | { state: "set"; value: V; source: StyleTarget }
  | { state: "inherited"; value: V; source: StyleTarget }
  | { state: "unset"; value?: undefined; source?: undefined };

export function resolveStyleValue(
  style: StyleSet,
  key: StyleKey,
  target: StyleTarget,
  viewport: Viewport,
): ValueState {
  const chain = inheritanceChain(target, viewport);
  for (const t of chain) {
    const props = style[t] as Record<string, unknown> | undefined;
    if (props && Object.hasOwn(props, key) && props[key] !== undefined) {
      return { state: t === target ? "set" : "inherited", value: props[key], source: t };
    }
  }
  return { state: "unset" };
}

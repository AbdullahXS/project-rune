import {
  STYLE_STATES,
  type StyleKey,
  type StyleSet,
  type StyleState,
  type StyleTarget,
} from "@rune/document";
import type { Viewport } from "../../store/editor-store.ts";

/** The screen size and the state being edited decide which style bucket an edit writes to. */
export function resolveTarget(viewport: Viewport, state: StyleState | null | false): StyleTarget {
  if (state) return state;
  return viewport === "desktop" ? "base" : viewport;
}

export const TARGET_LABEL: Record<StyleTarget, string> = {
  base: "Desktop",
  tablet: "Tablet",
  mobile: "Mobile",
  hover: "Hover",
  focus: "Focus",
  pressed: "Pressed",
  disabled: "Disabled",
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
    default:
      return [target, ...inheritanceChain(resolveTarget(viewport, null), viewport)];
  }
}

/** Every value that applies at a screen size, with a state on top when one is given. */
export function mergedStyle(style: StyleSet, viewport: Viewport, state: StyleState | null = null) {
  return Object.assign(
    {},
    ...inheritanceChain(resolveTarget(viewport, state), viewport)
      .reverse()
      .map((t) => style[t] ?? {}),
  ) as StyleSet["base"];
}

export const hasStates = (style: StyleSet) =>
  STYLE_STATES.some((s) => Object.keys(style[s] ?? {}).length > 0);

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
      return {
        state: t === target ? "set" : "inherited",
        value: props[key],
        source: t,
      } as ValueState;
    }
  }
  return { state: "unset" };
}

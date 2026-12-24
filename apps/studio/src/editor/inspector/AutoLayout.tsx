/** Hug the content, fill the space, or keep a size: per axis, as icons. */
import type { StyleKey, StyleProps } from "@rune/document";
import {
  type LucideIcon,
  MoveHorizontal,
  MoveVertical,
  RulerDimensionLine,
  Shrink,
} from "lucide-react";
import { getBridge } from "../bridge.ts";
import { IconChoice } from "../controls/index.tsx";
import { useEditorStore } from "../store-context.tsx";
import { useStyleCtx } from "./style-context.tsx";

export type Sizing = "hug" | "fill" | "fixed";
type Axis = "width" | "height";

/** Without a size of its own, what makes an element fill: its line of the parent, or the page flow. */
type Stretch = "line" | "flow" | null;

const STRETCHES = /^(?:normal|stretch|auto)$/;

export function stretchOf(
  axis: Axis,
  own: Pick<CSSStyleDeclaration, "display" | "position" | "alignSelf" | "justifySelf">,
  parent: Pick<CSSStyleDeclaration, "display" | "flexDirection" | "alignItems" | "justifyItems">,
): Stretch {
  if (own.position === "absolute") return null;
  const self = (value: string, all: string) =>
    STRETCHES.test(value === "auto" ? all : value) ? "line" : null;
  if (parent.display.includes("grid")) {
    return axis === "width"
      ? self(own.justifySelf, parent.justifyItems)
      : self(own.alignSelf, parent.alignItems);
  }
  if (parent.display.includes("flex")) {
    const cross = parent.flexDirection.startsWith("column") ? "width" : "height";
    return axis === cross ? self(own.alignSelf, parent.alignItems) : null;
  }
  return axis === "width" && !own.display.startsWith("inline") ? "flow" : null;
}

/** `main`: the axis its parent lays it out along, where filling means taking the free space. */
export function sizingOf(
  style: StyleProps,
  axis: Axis,
  main: boolean,
  stretched: Stretch = null,
): Sizing {
  const value = style[axis];
  if (value === "100%") return "fill";
  if (value !== undefined && value !== "auto") return "fixed";
  return stretched || (main && (style.flexGrow ?? 0) > 0) ? "fill" : "hug";
}

export function sizingChange(
  axis: Axis,
  main: boolean,
  to: Sizing,
  size: number,
  stretched: Stretch = null,
): { set: StyleProps; unset: StyleKey[] } {
  // Taking only its own room means no longer being stretched along the line.
  if (to === "hug" && stretched === "line") {
    return { set: { alignSelf: "flex-start" }, unset: [axis] };
  }
  if (to === "fixed") return { set: { [axis]: size }, unset: main ? ["flexGrow"] : [] };
  if (to === "hug") return { set: {}, unset: main ? [axis, "flexGrow"] : [axis] };
  return main ? { set: { flexGrow: 1 }, unset: [axis] } : { set: { [axis]: "100%" }, unset: [] };
}

export function SizingChoice({ axis, main }: { axis: Axis; main: boolean }) {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const mixed = ctx.mixed(axis) || (main && ctx.mixed("flexGrow"));
  const style = {
    [axis]: ctx.resolve(axis).value,
    flexGrow: ctx.resolve("flexGrow").value,
  } as StyleProps;
  const bridge = getBridge(store);
  const own = bridge?.style(ctx.node.id);
  const around = ctx.node.parentId ? bridge?.style(ctx.node.parentId) : undefined;
  const stretched = own && around ? stretchOf(axis, own, around) : null;
  const now = mixed ? null : sizingOf(style, axis, main, stretched);
  const fill: LucideIcon = axis === "width" ? MoveHorizontal : MoveVertical;
  return (
    <IconChoice<Sizing>
      label={`${axis} sizing`}
      words
      value={now}
      onChange={(to) => {
        const box = bridge?.box(ctx.node.id);
        const { set, unset } = sizingChange(
          axis,
          main,
          to,
          Math.round(box?.[axis] ?? 240),
          stretched,
        );
        const old = unset.filter((k) => ctx.resolve(k).state === "set");
        ctx.apply(
          { ...(Object.keys(set).length > 0 && { set }), ...(old.length > 0 && { unset: old }) },
          "Sizing",
          `sizing-${axis}`,
        );
      }}
      options={[
        // A block in the page flow always takes the whole line; it cannot hug.
        ...(stretched === "flow" ? [] : [{ id: "hug" as const, label: "Hug", icon: Shrink }]),
        { id: "fill", label: "Fill", icon: fill },
        { id: "fixed", label: "Fixed", icon: RulerDimensionLine },
      ]}
    />
  );
}

/**
 * The alignment buttons show sides. Where a text has a writing direction, its side is stored as
 * the start or end of it, so that turning the direction round mirrors the alignment.
 */
import type { StyleCtx } from "../inspector/style-context.tsx";
import { chosen, one } from "./values.tsx";

export type Side = "left" | "center" | "right" | "justify";

export function sideShown(stored: string, rtl: boolean): Side {
  if (stored === "start") return rtl ? "right" : "left";
  if (stored === "end") return rtl ? "left" : "right";
  return stored as Side;
}

export function storedFor(side: Side, rtl: boolean, directed: boolean): string {
  if (!(rtl || directed) || (side !== "left" && side !== "right")) return side;
  return (side === "right") === rtl ? "start" : "end";
}

const isRtl = (ctx: StyleCtx) => ctx.effective("direction") === "rtl";

export function alignSide(ctx: StyleCtx): Side | null {
  const value = chosen<string>(ctx, "textAlign");
  return value === null ? null : sideShown(value, isRtl(ctx));
}

export function applyAlign(ctx: StyleCtx, side: Side) {
  const directed = ctx.resolve("direction").value !== undefined;
  return ctx.apply(
    one("textAlign", storedFor(side, isRtl(ctx), directed)),
    "Align text",
    "textAlign",
  );
}

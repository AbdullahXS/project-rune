/**
 * How the type tools read and write. With a range of words selected on the canvas they work on
 * that range, otherwise on every selected element.
 */
import { fontFaceCss } from "@rune/compiler";
import type {
  Operation,
  RuneNode,
  StyleKey,
  StyleProps,
  TextFormat,
  TextFormatPatch,
} from "@rune/document";
import { createElement, type ReactNode, useMemo } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { getBridge } from "../bridge.ts";
import { effectiveText, useEffective } from "../inspector/effective.ts";
import {
  type StyleChange,
  StyleContext,
  type StyleCtx,
  useStyleCtx,
} from "../inspector/style-context.tsx";
import { resolveStyleValue, resolveTarget } from "../inspector/style-target.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import type { RangeLook } from "./look.ts";
import type { RichEdit } from "./rich-edit.ts";
import { useTextSession } from "./session.ts";

/** Element properties a range of words can have for itself. */
const RANGED: Partial<Record<StyleKey, keyof TextFormat>> = {
  fontFamily: "font",
  fontSize: "scale",
  fontWeight: "weight",
  fontStyle: "italic",
  color: "color",
};

const elementSize = (session: RichEdit) =>
  Number.parseFloat(
    session.el.ownerDocument.defaultView?.getComputedStyle(session.el).fontSize ?? "",
  ) || 16;

const round = (n: number, digits: number) => Number(n.toFixed(digits));

/** What a range says about an element property; undefined when it follows the element. */
function rangedValue(key: StyleKey, look: RangeLook, session: RichEdit): unknown {
  if (key === "textDecoration") {
    if (look.underline === "mixed" || look.strike === "mixed") return "mixed";
    return look.underline ? "underline" : look.strike ? "line-through" : undefined;
  }
  const name = RANGED[key];
  const value = name && look[name];
  if (value === undefined || value === "mixed") return value;
  if (key === "fontSize") return round((value as number) * elementSize(session), 2);
  if (key === "fontStyle") return value ? "italic" : "normal";
  return value;
}

function toFormat(change: StyleChange, session: RichEdit): TextFormatPatch {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(change.set ?? {}) as [StyleKey, unknown][]) {
    if (key === "textDecoration") {
      patch.underline = value === "underline" || null;
      patch.strike = value === "line-through" || null;
    } else if (key === "fontSize") {
      patch.scale = Math.min(
        20,
        Math.max(0.05, round((value as number) / elementSize(session), 8)),
      );
    } else if (key === "fontStyle") patch.italic = value === "italic";
    else if (RANGED[key]) patch[RANGED[key]] = value;
  }
  for (const key of change.unset ?? []) {
    if (key === "textDecoration") Object.assign(patch, { underline: null, strike: null });
    else if (RANGED[key]) patch[RANGED[key]] = null;
  }
  return patch as TextFormatPatch;
}

/** Compared by how the elements look, because a text style or a heading decides them too. */
const SEEN: ReadonlySet<StyleKey> = new Set([
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "lineHeight",
  "letterSpacing",
  "textTransform",
  "textDecoration",
  "textAlign",
  "color",
]);

/** A named weight takes the place of an exact one, also of one that lies close to it. */
export function withoutExactWeight(change: StyleChange, axes: StyleProps["fontAxes"]): StyleChange {
  const { set, unset } = change;
  if (axes?.wght === undefined || set?.fontWeight === undefined) return change;
  if (set.fontAxes || unset?.includes("fontAxes")) return change;
  const { wght: _, ...rest } = axes;
  return Object.keys(rest).length > 0
    ? { ...change, set: { ...set, fontAxes: rest } }
    : { ...change, unset: [...(unset ?? []), "fontAxes"] };
}

const isRanged = (key: string) => key === "textDecoration" || key in RANGED;

export type TypeCtx = StyleCtx & {
  /** Several operations as one undo step, for changes that bring a token with them. */
  applyWith(ops: Operation[], change: StyleChange, label: string, group: string): string | null;
  /** The words selected on the canvas, when the tools work on them alone. */
  ranged: RichEdit | null;
};

/** The style context, narrowed to the selected words while there are any. */
export function useTypeCtx(outer: StyleCtx): TypeCtx {
  const store = useEditorStore();
  const { session: any } = useTextSession();
  const session = any && outer.nodes.length === 1 && any.nodeId === outer.node.id ? any : null;
  const ranged = session && !session.isWhole() ? session : null;
  const look = ranged?.look();
  const spoken = (key: StyleKey) => (ranged && look ? rangedValue(key, look, ranged) : undefined);

  /** The shared look of several elements, or "Mixed"; undefined when it is not compared. */
  const together = (key: StyleKey): string | undefined => {
    if (outer.nodes.length < 2 || !SEEN.has(key)) return undefined;
    const all = outer.nodes.map((n) => {
      const css = liveCss(store, n.id);
      return css ? effectiveText(key, css) : undefined;
    });
    return all.every((v) => v === all[0]) ? all[0] : "Mixed";
  };

  const write = (ops: Operation[], change: StyleChange, label: string, group: string) => {
    const nodeOps: Operation[] = outer.nodes.map((n) => {
      const { set, unset } = withoutExactWeight(change, n.style[outer.target]?.fontAxes);
      return {
        type: "node.updateStyle",
        params: {
          nodeId: n.id,
          target: outer.target,
          ...(set && { set }),
          ...(unset && { unset }),
        },
      };
    });
    const past = store.getState().history.past;
    const r = store.getState().dispatch([...ops, ...nodeOps], {
      label,
      coalesceKey: `style:${outer.nodes.map((n) => n.id).join(",")}:${outer.target}:${group}`,
    });
    if (!r.ok) return r.error.message;
    if (session) {
      const now = store.getState().history.past;
      if (now !== past && now.at(-2) === past.at(-1)) {
        session.outside({
          undo: () => store.getState().undo(),
          redo: () => store.getState().redo(),
        });
      }
      const keys = [...Object.keys(change.set ?? {}), ...(change.unset ?? [])] as StyleKey[];
      const names = keys.flatMap((k): (keyof TextFormat)[] =>
        k === "textDecoration" ? ["underline", "strike"] : RANGED[k] ? [RANGED[k]] : [],
      );
      // The whole text takes the new look, also the words that had their own.
      if (names.length > 0) session.strip(names);
    }
    return null;
  };

  return {
    ...outer,
    ranged,
    mixed(key) {
      const own = spoken(key);
      if (own !== undefined) return own === "mixed";
      const all = together(key);
      return all === undefined ? outer.mixed(key) : all === "Mixed";
    },
    resolve(key) {
      const own = spoken(key);
      if (own === "mixed" || together(key) === "Mixed") {
        return { state: "set", value: undefined, source: outer.target };
      }
      return own === undefined
        ? outer.resolve(key)
        : { state: "set", value: own, source: outer.target };
    },
    effective(key) {
      const own = spoken(key);
      if (own === "mixed") return "Mixed";
      if (own !== undefined && typeof own !== "object") return String(own);
      return together(key) ?? outer.effective(key);
    },
    apply: (change, label, group) => apply([], change, label, group),
    applyWith: (ops, change, label, group) => apply(ops, change, label, group),
  };

  function apply(ops: Operation[], change: StyleChange, label: string, group: string) {
    const keys = [...Object.keys(change.set ?? {}), ...(change.unset ?? [])];
    // What is selected now counts, which may be newer than what was last drawn here.
    session?.sync();
    const ranged = session && !session.isWhole() ? session : null;
    if (ranged && keys.length > 0 && keys.every(isRanged)) {
      if (ops.length > 0) {
        const r = store.getState().dispatch(ops, { label });
        if (!r.ok) return r.error.message;
      }
      ranged.format(toFormat(change, ranged), label, group);
      return null;
    }
    return write(ops, change, label, group);
  }
}

/** Gives the rows inside it the narrowed context. */
export function TypeScope({ children }: { children: (ctx: TypeCtx) => ReactNode }) {
  const ctx = useTypeCtx(useStyleCtx());
  // Uploaded fonts are shown in the panel too, so their files are named here as well.
  const doc = useEditor((s) => s.doc);
  const urls = useAssetUrls(doc.assets);
  const faces = fontFaceCss(doc, (id) => urls.get(id));
  return createElement(
    StyleContext.Provider,
    { value: ctx },
    faces ? createElement("style", null, faces) : null,
    children(ctx),
  );
}

/** A style context for one element outside the inspector, such as the bar on the canvas. */
export function useNodeCtx(node: RuneNode): StyleCtx {
  const store = useEditorStore();
  const viewport = useEditor((s) => s.viewport);
  const mode = useEditor((s) => s.mode);
  const dna = useEditor((s) => s.doc.dna);
  const target = resolveTarget(viewport, null);
  const effective = useEffective(node.id);
  const nodes = useMemo(() => [node], [node]);
  return {
    node,
    nodes,
    dna,
    target,
    viewport,
    mode,
    state: null,
    editState: () => {},
    mixed: () => false,
    effective,
    resolve: (key) => resolveStyleValue(node.style, key, target, viewport),
    apply(change, label, group) {
      const r = store.getState().dispatch(
        [
          {
            type: "node.updateStyle",
            params: {
              nodeId: node.id,
              target,
              ...(change.set && { set: change.set }),
              ...(change.unset && { unset: change.unset }),
            },
          },
        ],
        { label, coalesceKey: `style:${node.id}:${target}:${group}` },
      );
      return r.ok ? null : r.error.message;
    },
  };
}

// ── reading ───────────────────────────────────────────────────────────────────

const firstFamily = (css: string) => css.split(",")[0]?.replace(/["']/g, "").trim() ?? "";

/** The font token whose family the element is drawn in. */
export function fontKeyOf(ctx: StyleCtx): string | undefined {
  if (ctx.mixed("fontFamily")) return undefined;
  const set = ctx.resolve("fontFamily").value as { token?: string } | undefined;
  if (set?.token) return set.token.slice("font.".length);
  const family = firstFamily(ctx.effective("fontFamily") ?? "");
  return Object.keys(ctx.dna.font).find((k) => ctx.dna.font[k]?.family === family);
}

/** A number as the element has it, or undefined for "Mixed" and before the canvas has drawn. */
export function numberOf(ctx: StyleCtx, key: StyleKey): number | undefined {
  const n = Number(ctx.effective(key));
  return ctx.effective(key) !== undefined && Number.isFinite(n) ? n : undefined;
}

export const TYPE_KEYS = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "textTransform",
] as const satisfies readonly StyleKey[];

/** The whole look of an element's type, as a text style stores it. */
export function typeOf(ctx: StyleCtx) {
  const font = fontKeyOf(ctx) ?? Object.keys(ctx.dna.font)[0];
  const size = numberOf(ctx, "fontSize");
  if (!font || size === undefined) return null;
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  const spacing = round(clamp(numberOf(ctx, "letterSpacing") ?? 0, -0.2, 1), 3);
  const transform = ctx.effective("textTransform");
  const known = (["uppercase", "lowercase", "capitalize"] as const).find((t) => t === transform);
  return {
    font,
    size: round(clamp(size, 6, 400), 2),
    lineHeight: round(clamp(numberOf(ctx, "lineHeight") ?? 1.5, 0.5, 4), 2),
    weight: clamp(Math.round((numberOf(ctx, "fontWeight") ?? 400) / 100) * 100, 100, 900),
    ...(spacing !== 0 && { letterSpacing: spacing }),
    ...(known && { transform: known }),
  };
}

export const isWords = (node: RuneNode) => node.type === "text" || node.type === "heading";
export const liveCss = (store: Parameters<typeof getBridge>[0], id: string) =>
  getBridge(store)?.style(id) ?? null;

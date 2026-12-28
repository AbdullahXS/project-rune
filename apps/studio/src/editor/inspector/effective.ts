/** What an element really looks like on the canvas, for fields whose value was never set by hand. */
import type { StyleKey } from "@rune/document";
import { useEffect, useState } from "react";
import { getBridge } from "../bridge.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";

type Css = Pick<CSSStyleDeclaration, "getPropertyValue">;

/** Style keys whose CSS name differs or whose value needs the box, not the declaration. */
const CSS_NAME: Partial<Record<StyleKey, string>> = {
  gridColumns: "grid-template-columns",
  borderWidth: "border-top-width",
  borderStyle: "border-top-style",
  borderColor: "border-top-color",
  borderRadius: "border-top-left-radius",
  textDecoration: "text-decoration-line",
  decorationStyle: "text-decoration-style",
  decorationColor: "text-decoration-color",
  backdropBlur: "backdrop-filter",
};

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const short = (n: number, digits = 2) => String(Number(n.toFixed(digits)));

/** `rgb(1 2 3 / .5)` in any spelling a browser uses, as `#rrggbb` or `#rrggbbaa`. */
export function toHex(css: string): string | undefined {
  const m = /^rgba?\(([^)]+)\)$/.exec(css.trim());
  if (!m) return undefined;
  const [r, g, b, a = "1"] = m[1]!.split(/[\s,/]+/).filter(Boolean);
  const alpha = a.endsWith("%") ? Number.parseFloat(a) / 100 : Number(a);
  if (alpha === 0) return "transparent";
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  const solid = `#${[r, g, b].map((n) => hex(Number(n))).join("")}`;
  return alpha < 1 ? solid + hex(alpha * 255) : solid;
}

/** The value as the matching field writes it, or undefined when there is nothing useful to show. */
export function effectiveText(key: StyleKey, css: Css): string | undefined {
  const raw = css.getPropertyValue(CSS_NAME[key] ?? kebab(key)).trim();
  if (!raw) return undefined;
  const px = /^-?[\d.]+px$/.test(raw) ? Number.parseFloat(raw) : null;
  const size = Number.parseFloat(css.getPropertyValue("font-size")) || 16;
  switch (key) {
    case "lineHeight":
      return px === null ? undefined : short(px / size);
    case "letterSpacing":
      return px === null ? "0" : short(px / size, 3);
    case "gridColumns":
      return raw === "none" ? undefined : String(raw.split(/\s+/).length);
    case "gap":
      return raw === "normal" ? "0" : raw.replaceAll("px", "").split(" ")[0];
    case "rowGap":
    case "columnGap":
      return raw === "normal" ? "0" : raw.replace("px", "");
    case "textAlign": {
      // The buttons show sides, which "start" and "end" are under either direction.
      const rtl = css.getPropertyValue("direction") === "rtl";
      return raw === "start"
        ? rtl
          ? "right"
          : "left"
        : raw === "end"
          ? rtl
            ? "left"
            : "right"
          : raw;
    }
    case "opacity":
      return raw;
    default:
      if (/colou?r$/i.test(key)) return toHex(raw);
      return px === null ? raw : short(px);
  }
}

/** Reads the element after the canvas has drawn the latest change. */
export function useEffective(nodeId: string): (key: StyleKey) => string | undefined {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const viewport = useEditor((s) => s.viewport);
  const [css, setCss] = useState<Css | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: any change to the design can change what is seen
  useEffect(() => {
    let frame = 0;
    // The canvas writes its styles in a layout effect and the frame may still be loading.
    const read = (tries: number) => {
      frame = requestAnimationFrame(() => {
        const live = getBridge(store)?.style(nodeId) ?? null;
        if (live || tries === 0) {
          // A new object, so the fields read the live declaration again.
          setCss(live ? { getPropertyValue: (name) => live.getPropertyValue(name) } : null);
        } else read(tries - 1);
      });
    };
    read(30);
    return () => cancelAnimationFrame(frame);
  }, [store, nodeId, doc, viewport]);
  return (key) => (css ? effectiveText(key, css) : undefined);
}

/** The person's own element, small and live, wearing a look it does not have yet. */
import type { StyleProps, StyleSet } from "@rune/document";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useSettled } from "../panels/view.ts";
import { useEditor } from "../store-context.tsx";
import { copyElement, forcedCss } from "./live-element.ts";

/** Smaller than this and nothing can be recognised, so the copy is cropped instead. */
const SMALLEST = 0.24;
const MARGIN = 10;
/** Words are shown at a size that can be read, however large they are on the page. */
const READABLE = 12;
const WORDS = new Set(["text", "heading"]);
/** These are recognised by how they are arranged, so all of it is shown. */
const WHOLE = new Set(["section", "frame", "root", "image", "vector", "instance"]);
/** Takes its size from what is in it, not from the space around it. */
const HUGS = new Set(["button", "link", "icon"]);

export function ElementPreview({
  nodeId,
  look,
  play = "",
  style: worn,
  height = 56,
  settle = 0,
  proportional = false,
}: {
  nodeId: string;
  /** Values on top of what the element has now. */
  look: StyleProps;
  /** Rules that move it, while there are any. */
  play?: string;
  /** Shown instead of everything it wears now. */
  style?: StyleSet;
  height?: number;
  /** Waits until the design has been left alone for this long before drawing again. */
  settle?: number;
  /** As wide as its box and as tall as it is on the page, up to `height`. */
  proportional?: boolean;
}) {
  const now = useDeferredValue(useEditor((s) => s.doc));
  const rested = useSettled(now, settle);
  const live = settle > 0 ? rested : now;
  const doc = useMemo(() => {
    const node = live.nodes[nodeId];
    return worn && node
      ? { ...live, nodes: { ...live.nodes, [nodeId]: { ...node, style: worn } as typeof node } }
      : live;
  }, [live, nodeId, worn]);
  const viewport = useEditor((s) => s.viewport);
  const type = doc.nodes[nodeId]?.type;
  const host = useRef<HTMLSpanElement>(null);
  const forced = useRef<HTMLStyleElement | null>(null);
  const [cell, setCell] = useState(0);
  const [behind, setBehind] = useState("");
  const css = useMemo(() => `${forcedCss(nodeId, look)}\n${play}`, [nodeId, look, play]);
  const latest = useRef(css);
  latest.current = css;

  useEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let at = 0;
    // In the next frame: a change of layout inside the observer would make it report a loop.
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(at);
      at = requestAnimationFrame(() => setCell(el.clientWidth));
    });
    watch.observe(el);
    return () => {
      cancelAnimationFrame(at);
      watch.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el || cell === 0) return;
    let at = 0;
    // The canvas writes its own styles after this render, and may still be loading.
    const draw = (tries: number) => {
      at = requestAnimationFrame(() => {
        const copy = copyElement(doc, nodeId, viewport);
        if (!copy) {
          if (tries > 0) draw(tries - 1);
          return;
        }
        const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
        const style = document.createElement("style");
        const words = type !== undefined && WORDS.has(type);
        const scale = words
          ? Math.min(1, READABLE / copy.fontSize)
          : proportional
            ? cell / copy.width
            : Math.max(
                type !== undefined && WHOLE.has(type) ? 0.02 : SMALLEST,
                Math.min(1, (cell - MARGIN) / copy.width, (height - MARGIN) / copy.height),
              );
        if (proportional)
          el.style.height = `${Math.round(Math.max(24, Math.min(height, copy.height * scale)))}px`;
        const own = `.r-${CSS.escape(nodeId)}`;
        const hugs = type !== undefined && HUGS.has(type);
        style.textContent = `${copy.css}
:host{pointer-events:none}
.b{all:initial;${copy.inherited};display:flex;align-items:${proportional ? "flex-start" : "center"};justify-content:${words ? "flex-start" : "center"};${words ? `padding:0 ${6 / scale}px;box-sizing:border-box;` : ""}zoom:${scale};width:100%;height:100%;overflow:visible}
${own}${own}${own}{position:relative;inset:auto;margin:0;flex:none;min-width:0;max-width:none;${words ? "flex:0 1 auto;width:auto;text-align:left;white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;" : hugs ? "" : `width:${copy.width}px;`}${type === "image" || type === "vector" ? `height:${copy.height}px;` : ""}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`;
        const rules = document.createElement("style");
        rules.textContent = latest.current;
        forced.current = rules;
        const box = document.createElement("div");
        box.className = "b";
        box.append(copy.element);
        root.replaceChildren(style, rules, box);
        setBehind(copy.behind);
      });
    };
    draw(20);
    return () => cancelAnimationFrame(at);
  }, [doc, nodeId, viewport, cell, height, type, proportional]);

  // Only this sheet changes with the look, so the element moves through its own transition.
  useEffect(() => {
    if (forced.current) forced.current.textContent = css;
  }, [css]);

  return (
    <span
      ref={host}
      className="ep"
      aria-hidden
      // The copy of a button or a link cannot be reached with Tab.
      inert
      // A picture of the design, judged like the canvas: not as our interface.
      data-look-skip
      style={{ height: proportional ? 40 : height, ...(behind && { background: behind }) }}
    />
  );
}

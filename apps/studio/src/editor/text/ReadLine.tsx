/** One line that says how the text reads, and puts it right after showing how that looks. */
import type { Operation } from "@rune/document";
import { Check, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { StyleCtx } from "../inspector/style-context.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { endPreview, previewLooks } from "./canvas-preview.ts";
import { type Reading, readingOf } from "./readability.ts";

const ratio = (n: number) => `${(Math.floor(n * 10) / 10).toFixed(1)}:1`;

export function ReadLine({ ctx }: { ctx: StyleCtx }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const viewport = useEditor((s) => s.viewport);
  const [all, setAll] = useState<Reading[]>([]);
  const ids = ctx.nodes.map((n) => n.id).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: any change to the design can change how it reads
  useEffect(() => {
    // After the canvas has drawn, and not on every step of a drag.
    const timer = setTimeout(
      () => setAll(ids.split(",").flatMap((id) => readingOf(store, id) ?? [])),
      180,
    );
    return () => clearTimeout(timer);
  }, [store, ids, doc, viewport]);
  useEffect(() => endPreview, []);

  if (all.length === 0) return null;
  const hard = all.filter((r) => r.problems.length > 0);
  const fixable = hard.filter((r) => Object.keys(r.fix).length > 0);
  const contrasts = all.flatMap((r) => r.contrast ?? []);
  const per = all.flatMap((r) => r.perLine ?? []);
  const has = (p: Reading["problems"][number]) => hard.some((r) => r.problems.includes(p));
  const after = fixable.flatMap((r) => (r.problems.includes("contrast") ? (r.after ?? []) : []));
  const show = () => previewLooks(fixable.map((r) => ({ nodeId: r.nodeId, look: r.fix })));
  const mend = () => {
    endPreview();
    const ops: Operation[] = fixable.map((r) => ({
      type: "node.updateStyle",
      params: { nodeId: r.nodeId, target: ctx.target, set: r.fix },
    }));
    store.getState().dispatch(ops, { label: "Make readable" });
  };
  return (
    <section
      className="tx-read"
      aria-label="Readability"
      data-hard={hard.length > 0 ? "" : undefined}
    >
      {hard.length > 0 ? (
        <TriangleAlert size={14} strokeWidth={1.5} aria-hidden />
      ) : (
        <Check size={14} strokeWidth={1.75} aria-hidden />
      )}
      <span>
        {contrasts.length > 0 ? (
          <span data-bad={has("contrast") ? "" : undefined}>
            Contrast {ratio(Math.min(...contrasts))}
            {after.length > 0 ? ` → ${ratio(Math.min(...after))}` : ""}
          </span>
        ) : null}
        {per.length > 0 ? (
          <span data-bad={has("long") ? "" : undefined}>{Math.max(...per)} per line</span>
        ) : null}
        {has("small") ? <span data-bad="">Small</span> : null}
      </span>
      {fixable.length > 0 ? (
        <button
          type="button"
          onPointerEnter={show}
          onPointerLeave={endPreview}
          onFocus={show}
          onBlur={endPreview}
          onClick={mend}
        >
          Fix
        </button>
      ) : null}
    </section>
  );
}

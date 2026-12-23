/** Where the selected elements are and how big, as the canvas drew them. */
import { useEffect, useState } from "react";
import { getBridge, type LayoutBox } from "../bridge.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";

export function useBoxes(ids: readonly string[]): LayoutBox[] {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const viewport = useEditor((s) => s.viewport);
  const [boxes, setBoxes] = useState<LayoutBox[]>([]);
  const key = ids.join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: any change to the design can move things
  useEffect(() => {
    let frame = 0;
    const read = (tries: number) => {
      frame = requestAnimationFrame(() => {
        const next = key.split(",").flatMap((id) => getBridge(store)?.box(id) ?? []);
        if (next.length === 0 && tries > 0) return read(tries - 1);
        setBoxes((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
      });
    };
    read(30);
    return () => cancelAnimationFrame(frame);
  }, [store, key, doc, viewport]);
  return boxes;
}

/** One rounded number for all of them, "Mixed", or undefined before the canvas has drawn. */
export function common(boxes: readonly LayoutBox[], side: keyof LayoutBox): string | undefined {
  const values = boxes.map((b) => Math.round(b[side] * 100) / 100);
  if (values.length === 0) return undefined;
  return values.every((v) => v === values[0]) ? String(values[0]) : "Mixed";
}

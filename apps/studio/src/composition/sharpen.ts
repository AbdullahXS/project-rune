import type { RuneDocument } from "@rune/document";
import type { Engine } from "./engine.ts";

/**
 * A resting 3D picture gets better in steps: smooth edges, soft shadows, lens blur. Each step is
 * taken only when the one before says that this device draws it without holding anything up.
 */

const PAUSE = 250;
/** Milliseconds the graphics chip may be busy with one picture. */
const BUSY = 400;

/** Whether a composition, or one inside it, has a 3D layer. */
export function showsScene(doc: RuneDocument, id: string, seen = new Set<string>()): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  return Object.values(doc.compositions?.[id]?.layers ?? {}).some(
    (l) => l.type === "scene" || (l.type === "comp" && showsScene(doc, l.props.compId, seen)),
  );
}

/** Milliseconds until the picture just asked for is really there. */
async function finished(canvas: HTMLCanvasElement) {
  const start = performance.now();
  (await createImageBitmap(canvas, 0, 0, 1, 1)).close();
  return performance.now() - start;
}

/** Begins after the first picture. Returns how to stop. */
export function sharpen(
  canvas: HTMLCanvasElement,
  draw: (samples: number) => void,
  { preview, still }: Pick<Engine["SCENE_SAMPLES"], "preview" | "still">,
  measure = finished,
): () => void {
  const steps = [preview, preview * 3, still];
  let stopped = false;
  let step = 0;
  const next = async () => {
    if (stopped) return;
    const samples = steps[step] as number;
    draw(samples);
    const cost = await measure(canvas).catch(() => Number.POSITIVE_INFINITY);
    const more = steps[++step];
    if (!stopped && more && (cost * more) / samples < BUSY) timer = setTimeout(next, 30);
  };
  let timer = setTimeout(next, PAUSE);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

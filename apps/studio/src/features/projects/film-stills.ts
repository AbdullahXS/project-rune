/** Stills of compositions, drawn one after another by one renderer that goes when it is idle. */
import type { Composition, RuneDocument } from "@rune/document";
import type { Renderer } from "@rune/render";
import { renderAssets } from "../../composition/assets.ts";
import { loadEngine } from "../../composition/engine.ts";
import { turnForStill } from "./still-gate.ts";

const IDLE = 4000;
let current: RuneDocument | null = null;
let drawer: Promise<{ canvas: HTMLCanvasElement; renderer: Renderer }> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let closing: ReturnType<typeof setTimeout> | undefined;

function open() {
  drawer ??= loadEngine().then((engine) => {
    const canvas = document.createElement("canvas");
    const assets = renderAssets(() => {
      if (!current) throw new Error("No project to draw");
      return current;
    });
    return { canvas, renderer: engine.createRenderer({ canvas, assets }) };
  });
  drawer.catch(() => {
    drawer = null;
  });
  return drawer;
}

const close = () => {
  void drawer?.then(({ renderer }) => renderer.dispose()).catch(() => {});
  drawer = null;
  current = null;
};

export const firstComposition = (doc: RuneDocument): Composition | undefined =>
  Object.values(doc.compositions ?? {})[0];

/** Draws a telling moment of the film into `target`, or leaves it when `live` says it is gone. */
export function drawStill(
  doc: RuneDocument,
  target: HTMLCanvasElement,
  width: number,
  live: () => boolean,
  at?: number,
): Promise<void> {
  const job = queue.then(async () => {
    const comp = firstComposition(doc);
    if (!comp || !live()) return;
    await turnForStill();
    if (!live()) return;
    clearTimeout(closing);
    try {
      const { canvas, renderer } = await open();
      current = doc;
      renderer.setDocument(doc);
      await renderer.prepare(comp.id);
      if (!live()) return;
      const time = Math.min(comp.duration - 1 / comp.fps, at ?? comp.duration * 0.57);
      renderer.render(comp.id, Math.max(0, time), {
        scale: Math.min(1, width / comp.width),
        samples: 0,
      });
      target.width = canvas.width;
      target.height = canvas.height;
      target.getContext("2d")?.drawImage(canvas, 0, 0);
    } finally {
      closing = setTimeout(close, IDLE);
    }
  });
  queue = job.catch(() => {});
  return job;
}

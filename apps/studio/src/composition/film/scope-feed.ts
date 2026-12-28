/** Hands every picture the stage has drawn to who measures it. */
type Watcher = (canvas: HTMLCanvasElement) => void;
const watchers = new Set<Watcher>();
let again: (() => void) | null = null;

/** Called right after drawing: later the canvas may be empty. */
export function frameDrawn(canvas: HTMLCanvasElement, redraw: () => void) {
  again = redraw;
  for (const w of watchers) w(canvas);
}

export function watchFrames(watcher: Watcher): () => void {
  watchers.add(watcher);
  again?.();
  return () => watchers.delete(watcher);
}

export const redrawStage = () => again?.();

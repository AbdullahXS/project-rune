export type Canvas2D = OffscreenCanvasRenderingContext2D;

export function createCanvas(width: number, height: number): OffscreenCanvas {
  return new OffscreenCanvas(width, height);
}

export function context2d(canvas: OffscreenCanvas): Canvas2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This device cannot draw on a 2D canvas.");
  return ctx;
}

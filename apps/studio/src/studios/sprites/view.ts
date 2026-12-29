/** How large a frame is shown, and pixels on a canvas. */
import type { Pixels } from "@rune/sprites";
import { useEffect, useRef, useState } from "react";

export function paintOn(canvas: HTMLCanvasElement | null, pixels: Pixels | undefined): void {
  const context = canvas?.getContext("2d");
  if (!context || !canvas || !pixels) return;
  // Setting the size clears it, so only when it is another one.
  if (canvas.width !== pixels.width) canvas.width = pixels.width;
  if (canvas.height !== pixels.height) canvas.height = pixels.height;
  const image = context.createImageData(pixels.width, pixels.height);
  image.data.set(pixels.data);
  context.putImageData(image, 0, 0);
}

/** Whole steps keep every pixel the same size; large pictures are made to fit. */
export function useZoom(shown: Pixels | undefined) {
  const host = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!host.current) return;
    const seen = new ResizeObserver(([entry]) => {
      if (entry) setRoom({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    seen.observe(host.current);
    return () => seen.disconnect();
  }, []);
  const fit = shown ? Math.min(room.width / shown.width, room.height / shown.height) : 1;
  return { host, zoom: fit >= 1 ? Math.floor(fit) : fit };
}

/** One frame, large and sharp, with its neighbours shining through and a grid along the pixels. */
import { type Frame, onion } from "@rune/sprites";
import { useEffect, useMemo, useRef, useState } from "react";

export interface Skin {
  before: number;
  after: number;
}

export function FrameView({
  frames,
  index,
  skin,
  grid,
  label,
}: {
  frames: readonly Frame[];
  index: number;
  skin: Skin | null;
  grid: boolean;
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!host.current) return;
    const seen = new ResizeObserver(([entry]) => {
      if (entry) setRoom({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    seen.observe(host.current);
    return () => seen.disconnect();
  }, []);

  const shown = useMemo(() => {
    const at = (i: number) => frames[i]?.pixels;
    const current = at(index);
    if (!current || !skin) return current;
    const near = (count: number, step: 1 | -1) =>
      Array.from({ length: count }, (_, k) => at(index + step * (k + 1))).filter((p) => !!p);
    return onion(current, near(skin.before, -1), near(skin.after, 1));
  }, [frames, index, skin]);

  // Whole steps keep every pixel the same size; large pictures are made to fit.
  const fit = shown ? Math.min(room.width / shown.width, room.height / shown.height) : 1;
  const zoom = fit >= 1 ? Math.floor(fit) : fit;
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context || !shown || !canvas.current) return;
    canvas.current.width = shown.width;
    canvas.current.height = shown.height;
    const image = context.createImageData(shown.width, shown.height);
    image.data.set(shown.data);
    context.putImageData(image, 0, 0);
  }, [shown]);

  return (
    <div className="sp-room" ref={host}>
      {shown ? (
        <div
          className="sp-frame"
          data-grid={(grid && zoom >= 4) || undefined}
          style={{
            width: shown.width * zoom,
            height: shown.height * zoom,
            ["--px" as string]: `${zoom}px`,
          }}
        >
          <canvas ref={canvas} role="img" aria-label={label} />
        </div>
      ) : null}
    </div>
  );
}
